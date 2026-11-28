import { createWorker, PSM, type Worker } from 'tesseract.js';

/**
 * Label-reading OCR pipeline for tiny medicine-strip print.
 *
 * Why this exists (root causes fixed):
 *  - The old code created a NEW Tesseract worker on every scan and gave it 2.8 s,
 *    so on phones it timed out and returned empty text. We now keep ONE warm worker.
 *  - Full, low-resolution frames were OCR'd as-is. We now pick the sharpest frame
 *    from a short burst, crop to the guide box, upscale, boost contrast, and auto-invert
 *    light-on-dark foil print before recognition.
 */

let workerPromise: Promise<Worker> | null = null;

export function warmUpOcr(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
      });
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export interface Roi {
  x: number; // 0..1
  y: number;
  w: number;
  h: number;
}

/** Matches the dashed guide box shown on screen. */
export const GUIDE_ROI: Roi = { x: 0.06, y: 0.08, w: 0.88, h: 0.84 };

function toGray(data: Uint8ClampedArray): Float32Array {
  const gray = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return gray;
}

/** Variance of a 4-neighbour Laplacian — standard focus/blur measure. */
export function sharpnessScore(source: CanvasImageSource, srcW: number, srcH: number, roi: Roi = GUIDE_ROI): number {
  const w = 240;
  const h = Math.max(1, Math.round((240 * (srcH * roi.h)) / Math.max(1, srcW * roi.w)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(source, srcW * roi.x, srcH * roi.y, srcW * roi.w, srcH * roi.h, 0, 0, w, h);
  const gray = toGray(ctx.getImageData(0, 0, w, h).data);

  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Mean brightness 0..255 of the guide region (for low-light warnings). */
export function brightnessScore(source: CanvasImageSource, srcW: number, srcH: number, roi: Roi = GUIDE_ROI): number {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 48;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 128;
  ctx.drawImage(source, srcW * roi.x, srcH * roi.y, srcW * roi.w, srcH * roi.h, 0, 0, 64, 48);
  const gray = toGray(ctx.getImageData(0, 0, 64, 48).data);
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i];
  return s / gray.length;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Grabs a short burst of frames from the live video and keeps the sharpest one
 * (hand shake / autofocus hunting are the #1 reason small print is unreadable).
 */
export async function captureSharpestFrame(
  video: HTMLVideoElement,
  target: HTMLCanvasElement,
  frames = 4,
  gapMs = 110
): Promise<{ sharpness: number; brightness: number }> {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  let best = -1;
  let bestBrightness = 128;
  const scratch = document.createElement('canvas');
  scratch.width = vw;
  scratch.height = vh;
  const sctx = scratch.getContext('2d');

  for (let i = 0; i < frames; i++) {
    sctx?.drawImage(video, 0, 0, vw, vh);
    const s = sharpnessScore(scratch, vw, vh);
    if (s > best) {
      best = s;
      bestBrightness = brightnessScore(scratch, vw, vh);
      target.width = vw;
      target.height = vh;
      target.getContext('2d')?.drawImage(scratch, 0, 0);
    }
    if (i < frames - 1) await sleep(gapMs);
  }
  return { sharpness: best, brightness: bestBrightness };
}

/**
 * Crop → upscale (capped at 960px so mobile UI & live camera NEVER lag) → grayscale → contrast stretch → optional invert.
 */
export function preprocessForOcr(src: HTMLCanvasElement, invert: boolean, roi: Roi = GUIDE_ROI): HTMLCanvasElement {
  const sx = src.width * roi.x;
  const sy = src.height * roi.y;
  const sw = src.width * roi.w;
  const sh = src.height * roi.h;
  const targetW = Math.min(960, Math.max(640, sw));
  const scale = targetW / Math.max(1, sw);

  const out = document.createElement('canvas');
  out.width = Math.round(sw * scale);
  out.height = Math.round(sh * scale);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, out.width, out.height);

  const img = ctx.getImageData(0, 0, out.width, out.height);
  const gray = toGray(img.data);

  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[Math.min(255, Math.max(0, gray[i] | 0))]++;
  const lowCut = gray.length * 0.02;
  const highCut = gray.length * 0.98;
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowCut) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highCut) {
      hi = v;
      break;
    }
  }
  const range = Math.max(1, hi - lo);

  for (let i = 0, p = 0; i < img.data.length; i += 4, p++) {
    let v = ((gray[p] - lo) * 255) / range;
    v = Math.min(255, Math.max(0, v));
    if (invert) v = 255 - v;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function meaningfulWordCount(text: string): number {
  return (text.match(/[A-Za-z]{4,}/g) || []).length;
}

export interface OcrResult {
  text: string;
  confidence: number; // 0..1
  passes: number;
}

async function recognizeWithTimeout(worker: Worker, canvas: HTMLCanvasElement, ms: number) {
  return Promise.race([
    worker.recognize(canvas),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/**
 * Reads the printed label. Picks polarity from brightness (dark foil ⇒ invert),
 * and runs the opposite polarity as a second pass only if the first found little text.
 */
export async function readLabel(src: HTMLCanvasElement, brightness = 128): Promise<OcrResult> {
  let worker: Worker;
  try {
    worker = await warmUpOcr();
  } catch {
    return { text: '', confidence: 0, passes: 0 };
  }

  const firstInvert = brightness < 105;
  const texts: string[] = [];
  let conf = 0;
  let passes = 0;

  const first = await recognizeWithTimeout(worker, preprocessForOcr(src, firstInvert), 12000);
  passes++;
  if (first?.data) {
    texts.push(first.data.text || '');
    conf = (first.data.confidence || 0) / 100;
  }

  if (meaningfulWordCount(texts.join(' ')) < 3) {
    const second = await recognizeWithTimeout(worker, preprocessForOcr(src, !firstInvert), 12000);
    passes++;
    if (second?.data) {
      texts.push(second.data.text || '');
      conf = Math.max(conf, (second.data.confidence || 0) / 100);
    }
  }

  return {
    text: texts.join('\n').replace(/[^\S\n]+/g, ' ').trim(),
    confidence: Number(conf.toFixed(2)),
    passes,
  };
}
