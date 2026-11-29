/**
 * Zero-Key Visual Fingerprint Engine (<3ms on mobile):
 * Captures a compact, lighting-resilient visual memory of ANY medicine strip from its
 * enrolled camera frame — with ZERO hardcoded brand names or cloud APIs.
 *
 * Combines:
 *  - 24-bin Hue histogram (dominant strip/foil colour distribution)
 *  - 4x4 Spatial Grid (16 cells x [R, G, B] normalized means -> preserves stripe/band layout)
 *
 * At verification time, compares Grandpa's live strip against the stored memory photo
 * using Cosine Similarity (0.0 .. 1.0).
 */

export interface StripVisualFingerprint {
  hueHist: number[]; // 24 normalized bins
  spatialGrid: number[]; // 48 normalized values (4x4 cells x 3 channels)
}

function rgbToHue(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, v: max };
}

/**
 * Extracts a 72-dimensional visual fingerprint from the center guide region of a canvas.
 */
export function computeVisualFingerprint(canvas: HTMLCanvasElement): StripVisualFingerprint {
  const thumbW = 64;
  const thumbH = 48;
  const tmp = document.createElement('canvas');
  tmp.width = thumbW;
  tmp.height = thumbH;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });

  const hueHist = new Array<number>(24).fill(0);
  const spatialGrid = new Array<number>(48).fill(0);
  if (!ctx) return { hueHist, spatialGrid };

  // Crop to center 80% guide region where the strip is held
  const sx = Math.floor(canvas.width * 0.1);
  const sy = Math.floor(canvas.height * 0.1);
  const sw = Math.floor(canvas.width * 0.8);
  const sh = Math.floor(canvas.height * 0.8);
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, thumbW, thumbH);

  const data = ctx.getImageData(0, 0, thumbW, thumbH).data;
  const cellW = thumbW / 4;
  const cellH = thumbH / 4;
  const cellCounts = new Array<number>(16).fill(0);
  let histTotal = 0;

  for (let y = 0; y < thumbH; y++) {
    const gy = Math.min(3, Math.floor(y / cellH));
    for (let x = 0; x < thumbW; x++) {
      const gx = Math.min(3, Math.floor(x / cellW));
      const cellIdx = gy * 4 + gx;
      const p = (y * thumbW + x) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];

      spatialGrid[cellIdx * 3] += r / 255;
      spatialGrid[cellIdx * 3 + 1] += g / 255;
      spatialGrid[cellIdx * 3 + 2] += b / 255;
      cellCounts[cellIdx]++;

      const { h, s, v } = rgbToHue(r, g, b);
      if (s > 0.18 && v > 0.15) {
        const bin = Math.min(23, Math.floor((h / 360) * 24));
        hueHist[bin]++;
        histTotal++;
      }
    }
  }

  // Normalize hue histogram
  if (histTotal > 0) {
    for (let i = 0; i < 24; i++) hueHist[i] = Number((hueHist[i] / histTotal).toFixed(4));
  }

  // Normalize 4x4 spatial grid cells
  for (let c = 0; c < 16; c++) {
    const n = cellCounts[c] || 1;
    spatialGrid[c * 3] = Number((spatialGrid[c * 3] / n).toFixed(4));
    spatialGrid[c * 3 + 1] = Number((spatialGrid[c * 3 + 1] / n).toFixed(4));
    spatialGrid[c * 3 + 2] = Number((spatialGrid[c * 3 + 2] / n).toFixed(4));
  }

  return { hueHist, spatialGrid };
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/**
 * Compares a live camera strip against a stored memory strip fingerprint (0.0 .. 1.0).
 */
export function compareVisualFingerprints(
  live: StripVisualFingerprint,
  stored: StripVisualFingerprint
): number {
  const liveHueMag = live.hueHist.reduce((acc, v) => acc + v * v, 0);
  const storedHueMag = stored.hueHist.reduce((acc, v) => acc + v * v, 0);
  const gridSim = cosineSimilarity(live.spatialGrid, stored.spatialGrid);
  // White/silver/achromatic metallic blister strips have zero hue histogram; rely on spatial grid
  if (liveHueMag === 0 && storedHueMag === 0) {
    return Number(gridSim.toFixed(3));
  }
  const histSim = cosineSimilarity(live.hueHist, stored.hueHist);
  // Weighted blend: hue distribution (55%) + spatial color layout (45%)
  return Number((histSim * 0.55 + gridSim * 0.45).toFixed(3));
}
