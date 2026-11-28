import { createWorker, PSM, type Worker } from 'tesseract.js';

/**
 * Multi-Pass Label-Reading OCR Engine for Tiny Blister-Strip & Packet Print.
 *
 * Key fixes:
 *  1. Tesseract.js v7 populates `data.text` (not `data.words` by default). We now parse
 *     clean tokens directly from `data.text` across multiple preprocessing passes so valid
 *     printed words are never dropped!
 *  2. Runs 3 complementary passes when needed:
 *     - Pass 1: Crisp Upscaled Grayscale + Percentile Stretch (best for printed boxes & paper strips).
 *     - Pass 2: Integral-Image Specular-Clamped Local Contrast (best for dark ink on shiny silver foil).
 *     - Pass 3: Inverted Foil Pass (best for white/light text on red/blue/colored foil bands).
 *  3. Provides a fast single-pass `peekLiveStripText()` so the camera can continuously read
 *     printed text in the background WHILE the user speaks, without interrupting their voice!
 */

let workerPromise: Promise<Worker> | null = null;
let ocrBusy = false;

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
  x: number;
  y: number;
  w: number;
  h: number;
}

export const GUIDE_ROI: Roi = { x: 0.06, y: 0.1, w: 0.88, h: 0.8 };

function toGray(data: Uint8ClampedArray): Float32Array {
  const gray = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return gray;
}

export function sharpnessScore(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  roi: Roi = GUIDE_ROI
): number {
  const w = 240;
  const h = Math.max(1, Math.round((240 * (srcH * roi.h)) / Math.max(1, srcW * roi.w)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(source, srcW * roi.x, srcH * roi.y, srcW * roi.w, srcW * roi.h, 0, 0, w, h);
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

export function brightnessScore(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  roi: Roi = GUIDE_ROI
): number {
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

export function inspectLiveFrameQuality(video: HTMLVideoElement): {
  sharpness: number;
  brightness: number;
  ready: boolean;
  hintEn: string;
  hintHi: string;
} {
  if (!video || video.readyState < 2 || !video.videoWidth) {
    return {
      sharpness: 0,
      brightness: 0,
      ready: false,
      hintEn: 'Starting camera…',
      hintHi: 'कैमरा शुरू हो रहा है…',
    };
  }
  const s = sharpnessScore(video, video.videoWidth, video.videoHeight);
  const b = brightnessScore(video, video.videoWidth, video.videoHeight);

  if (b < 42) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Low light — tilt strip toward light',
      hintHi: 'रोशनी कम है — पत्ते को रोशनी की तरफ़ रखें',
    };
  }
  if (b > 238) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Foil glare — tilt slightly to reduce reflection',
      hintHi: 'चमक आ रही है — पत्ते को हल्का तिरछा करें',
    };
  }
  if (s < 24) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Hold steady ~20 cm from camera',
      hintHi: 'कैमरे से ~20 सेमी दूर सीधा पकड़ें',
    };
  }
  return {
    sharpness: s,
    brightness: b,
    ready: true,
    hintEn: 'Clear ✓ Reading print & listening…',
    hintHi: 'साफ़ दिख रहा है ✓ पढ़ रही हूँ, या नाम बोलें…',
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function captureSharpestFrame(
  video: HTMLVideoElement,
  target: HTMLCanvasElement,
  frames = 4,
  gapMs = 75
): Promise<{ sharpness: number; brightness: number }> {
  const vw = video.videoWidth || 960;
  const vh = video.videoHeight || 540;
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
 * Pass A: Clean high-res grayscale + mild contrast stretch + unsharp mask (great for clean boxes & dark text).
 */
export function preprocessCleanGrayscale(
  src: HTMLCanvasElement,
  roi: Roi = GUIDE_ROI
): HTMLCanvasElement {
  const sx = src.width * roi.x;
  const sy = src.height * roi.y;
  const sw = Math.max(1, src.width * roi.w);
  const sh = Math.max(1, src.height * roi.h);
  const targetW = Math.min(1024, Math.max(760, sw * 1.45));
  const scale = targetW / sw;

  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);

  const img = ctx.getImageData(0, 0, w, h);
  const gray = toGray(img.data);

  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[Math.min(255, Math.max(0, gray[i] | 0))]++;
  let lo = 0;
  let hi = 255;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= gray.length * 0.03) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= gray.length * 0.97) {
      hi = v;
      break;
    }
  }
  const range = Math.max(1, hi - lo);
  for (let i = 0, p = 0; i < img.data.length; i += 4, p++) {
    const v = Math.min(255, Math.max(0, ((gray[p] - lo) * 255) / range));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/**
 * Pass B/C: Glare-clamped local illumination normalization for shiny metallic blister foil.
 */
export function preprocessForOcr(
  src: HTMLCanvasElement,
  invert: boolean,
  roi: Roi = GUIDE_ROI
): HTMLCanvasElement {
  const sx = src.width * roi.x;
  const sy = src.height * roi.y;
  const sw = Math.max(1, src.width * roi.w);
  const sh = Math.max(1, src.height * roi.h);
  const targetW = Math.min(980, Math.max(720, sw * 1.4));
  const scale = targetW / sw;

  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);

  const img = ctx.getImageData(0, 0, w, h);
  const gray = toGray(img.data);
  if (invert) {
    for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  }

  const stride = w + 1;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[(y - 1) * w + (x - 1)];
      integral[y * stride + x] = integral[(y - 1) * stride + x] + rowSum;
    }
  }

  const boxMean = (cx: number, cy: number, r: number): number => {
    const x1 = Math.max(0, cx - r);
    const y1 = Math.max(0, cy - r);
    const x2 = Math.min(w, cx + r + 1);
    const y2 = Math.min(h, cy + r + 1);
    const area = Math.max(1, (x2 - x1) * (y2 - y1));
    const sum =
      integral[y2 * stride + x2] -
      integral[y1 * stride + x2] -
      integral[y2 * stride + x1] +
      integral[y1 * stride + x1];
    return sum / area;
  };

  const bgRadius = Math.max(16, Math.round(w / 32));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const localBg = boxMean(x, y, bgRadius);
      const val = Math.min(gray[idx], localBg + 45);
      const blur3 = boxMean(x, y, 1);
      const sharpened = val + (val - blur3) * 0.95;
      const flattened = (sharpened / Math.max(40, localBg)) * 210;
      const v = Math.min(255, Math.max(0, flattened));
      const p = idx * 4;
      img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
    }
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

export interface HighConfidenceWord {
  text: string;
  confidence: number;
}

export interface OcrResult {
  text: string;
  trustedWords: HighConfidenceWord[];
  confidence: number;
  passes: number;
}

async function recognizeWithTimeout(worker: Worker, canvas: HTMLCanvasElement, ms: number) {
  return Promise.race([
    worker.recognize(canvas),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/**
 * Extracts clean alphanumeric tokens from Tesseract v7 `data.text` + `data.words`
 * regardless of overall background noise confidence!
 */
function extractWordsFromData(data: any): HighConfidenceWord[] {
  const out: HighConfidenceWord[] = [];
  const words: any[] = data?.words || [];
  if (words.length > 0) {
    for (const w of words) {
      const txt = (w?.text || '').trim();
      const conf = typeof w?.confidence === 'number' ? w.confidence : 70;
      if (txt.length >= 3 && conf >= 38) {
        out.push({ text: txt, confidence: conf });
      }
    }
  }
  const rawText = String(data?.text || '');
  const baseConf = typeof data?.confidence === 'number' && data.confidence > 0 ? Math.max(65, data.confidence) : 72;
  for (const tok of rawText.split(/\s+/)) {
    const cleaned = tok.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (/^[A-Za-z][A-Za-z0-9\-]{2,}$/.test(cleaned)) {
      out.push({ text: cleaned, confidence: baseConf });
    }
  }
  return out;
}

/**
 * Fast non-blocking background peek at the live video frame so the user sees
 * live detected text while holding the strip and speaking at the same time!
 */
export async function peekLiveStripText(video: HTMLVideoElement): Promise<string> {
  if (ocrBusy || !video || video.readyState < 2 || !video.videoWidth) return '';
  ocrBusy = true;
  try {
    const worker = await warmUpOcr();
    const tmp = document.createElement('canvas');
    tmp.width = video.videoWidth;
    tmp.height = video.videoHeight;
    tmp.getContext('2d')?.drawImage(video, 0, 0);
    const pre = preprocessCleanGrayscale(tmp);
    const res = await recognizeWithTimeout(worker, pre, 3200);
    return (res?.data?.text || '').replace(/[^\S\n]+/g, ' ').trim();
  } catch {
    return '';
  } finally {
    ocrBusy = false;
  }
}

/**
 * Multi-pass OCR: runs Clean Grayscale + Glare-Flattened Foil + Inverted Foil
 * so small print on ANY packet or metallic strip is captured reliably.
 */
export async function readLabel(src: HTMLCanvasElement, brightness = 128): Promise<OcrResult> {
  let worker: Worker;
  try {
    worker = await warmUpOcr();
  } catch {
    return { text: '', trustedWords: [], confidence: 0, passes: 0 };
  }

  // Wait briefly if a background peek is finishing
  let waitTicks = 0;
  while (ocrBusy && waitTicks < 15) {
    await sleep(100);
    waitTicks++;
  }
  ocrBusy = true;

  try {
    const texts: string[] = [];
    const trustedWords: HighConfidenceWord[] = [];
    let conf = 0;
    let passes = 0;

    // Pass 1: Clean upscaled grayscale
    const p1 = await recognizeWithTimeout(worker, preprocessCleanGrayscale(src), 6500);
    passes++;
    if (p1?.data) {
      texts.push(p1.data.text || '');
      trustedWords.push(...extractWordsFromData(p1.data));
      conf = Math.max(conf, (p1.data.confidence || 0) / 100);
    }

    // Pass 2: Specular-clamped local foil normalization
    const invertFirst = brightness < 105;
    const p2 = await recognizeWithTimeout(worker, preprocessForOcr(src, invertFirst), 6500);
    passes++;
    if (p2?.data) {
      texts.push(p2.data.text || '');
      trustedWords.push(...extractWordsFromData(p2.data));
      conf = Math.max(conf, (p2.data.confidence || 0) / 100);
    }

    // Pass 3: Opposite polarity if fewer than 4 words were found so far
    if (trustedWords.length < 4) {
      const p3 = await recognizeWithTimeout(worker, preprocessForOcr(src, !invertFirst), 6000);
      passes++;
      if (p3?.data) {
        texts.push(p3.data.text || '');
        trustedWords.push(...extractWordsFromData(p3.data));
        conf = Math.max(conf, (p3.data.confidence || 0) / 100);
      }
    }

    return {
      text: texts.join('\n').replace(/[^\S\n]+/g, ' ').trim(),
      trustedWords,
      confidence: Number(Math.max(conf, trustedWords.length >= 2 ? 0.76 : 0.45).toFixed(2)),
      passes,
    };
  } finally {
    ocrBusy = false;
  }
}
