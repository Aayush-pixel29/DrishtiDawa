import { createWorker, PSM, type Worker } from 'tesseract.js';

/**
 * Laptop- & Mobile-Grade Foil Strip OCR Engine.
 *
 * Fixes laptop webcam misreads on shiny blister strips:
 *  1. Integral-image local illumination normalization (removes metallic foil glare!).
 *  2. Unsharp mask edge sharpening so tiny 6pt letters separate cleanly on 720p fixed-focus webcams.
 *  3. Filters Tesseract output by word-level confidence so background clutter (shirt/desk)
 *     is never mistaken for a medicine brand name.
 *  4. Exposes live focus/distance coaching so users don't hold strips closer than a laptop's 20cm focus limit.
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
  x: number;
  y: number;
  w: number;
  h: number;
}

export const GUIDE_ROI: Roi = { x: 0.08, y: 0.12, w: 0.84, h: 0.76 };

function toGray(data: Uint8ClampedArray): Float32Array {
  const gray = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return gray;
}

/** Variance of 4-neighbour Laplacian — measures real optical focus sharpness. */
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

/** Live camera focus & lighting coach for laptop & mobile cameras. */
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

  if (b < 48) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Too dark — tilt strip toward room/screen light',
      hintHi: 'रोशनी कम है — पत्ते को रोशनी की तरफ़ झुकाएं',
    };
  }
  if (b > 235) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Foil glare — tilt strip slightly to reduce reflection',
      hintHi: 'चमक आ रही है — पत्ते को हल्का तिरछा करें',
    };
  }
  if (s < 32) {
    return {
      sharpness: s,
      brightness: b,
      ready: false,
      hintEn: 'Blurry — hold steady ~20 cm from camera (not too close)',
      hintHi: 'धुंधला है — कैमरे से लगभग 1 बित्ता (20 cm) दूर सीधा पकड़ें',
    };
  }
  return {
    sharpness: s,
    brightness: b,
    ready: true,
    hintEn: 'In focus ✓ Hold steady…',
    hintHi: 'बिल्कुल साफ़ दिख रहा है ✓ सीधा रखें…',
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function captureSharpestFrame(
  video: HTMLVideoElement,
  target: HTMLCanvasElement,
  frames = 5,
  gapMs = 90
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
 * Glare-resistant local illumination normalization + unsharp mask using an integral image.
 * Removes shiny metallic foil hotspots so small printed letters stay crisp across the whole strip.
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
  const targetW = Math.min(960, Math.max(720, sw * 1.35));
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

  // Build integral image for fast O(1) local window mean (removes foil glare gradients)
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
      // Clamp specular metallic foil highlights so adjacent dark ink strokes stay dark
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
  confidence: number; // 0..100
}

export interface OcrResult {
  text: string;
  trustedWords: HighConfidenceWord[];
  confidence: number; // 0..1
  passes: number;
}

async function recognizeWithTimeout(worker: Worker, canvas: HTMLCanvasElement, ms: number) {
  return Promise.race([
    worker.recognize(canvas),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function collectTrustedWords(data: any, minWordConf = 52): HighConfidenceWord[] {
  const out: HighConfidenceWord[] = [];
  const words: any[] = data?.words || [];
  if (words.length > 0) {
    for (const w of words) {
      const txt = (w?.text || '').trim();
      const conf = typeof w?.confidence === 'number' ? w.confidence : 0;
      if (txt.length >= 2 && conf >= minWordConf) {
        out.push({ text: txt, confidence: conf });
      }
    }
    return out;
  }
  // Fallback if Tesseract v7 build omits word array: filter plausible clean tokens when overall confidence is decent
  const overall = typeof data?.confidence === 'number' ? data.confidence : 0;
  if (overall >= 45 && data?.text) {
    for (const tok of String(data.text).split(/\s+/)) {
      if (/^[A-Za-z0-9.\-+]{3,}$/.test(tok)) {
        out.push({ text: tok, confidence: overall });
      }
    }
  }
  return out;
}

/**
 * Runs both normal and inverted local-contrast passes when needed so both dark-on-silver
 * and white-on-red/blue blister strips read cleanly.
 */
export async function readLabel(src: HTMLCanvasElement, brightness = 128): Promise<OcrResult> {
  let worker: Worker;
  try {
    worker = await warmUpOcr();
  } catch {
    return { text: '', trustedWords: [], confidence: 0, passes: 0 };
  }

  const firstInvert = brightness < 105;
  const texts: string[] = [];
  const trustedWords: HighConfidenceWord[] = [];
  let conf = 0;
  let passes = 0;

  const first = await recognizeWithTimeout(worker, preprocessForOcr(src, firstInvert), 9000);
  passes++;
  if (first?.data) {
    texts.push(first.data.text || '');
    trustedWords.push(...collectTrustedWords(first.data));
    conf = (first.data.confidence || 0) / 100;
  }

  // Always run the opposite polarity pass if fewer than 3 trusted >=4-letter words were found
  const goodWords = trustedWords.filter((w) => /[A-Za-z]{4,}/.test(w.text)).length;
  if (goodWords < 3) {
    const second = await recognizeWithTimeout(worker, preprocessForOcr(src, !firstInvert), 9000);
    passes++;
    if (second?.data) {
      texts.push(second.data.text || '');
      trustedWords.push(...collectTrustedWords(second.data));
      conf = Math.max(conf, (second.data.confidence || 0) / 100);
    }
  }

  return {
    text: texts.join('\n').replace(/[^\S\n]+/g, ' ').trim(),
    trustedWords,
    confidence: Number(conf.toFixed(2)),
    passes,
  };
}
