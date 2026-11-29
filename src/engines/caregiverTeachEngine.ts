import { DoseSlot, PrescriptionItem, StripColor, VisualSignature } from '../data/prescriptions';
import { computeVisualFingerprint } from './visualFingerprint';

export interface ParsedCaregiverTeach {
  name: string;
  dosage: string;
  purpose: string;
  slot: DoseSlot;
  scheduledTime: string;
  doseInstruction: string;
  aliases: string[];
}

/**
 * Parses natural spoken caregiver enrollment like:
 * "This is Zerodol-MR, Aceclofenac 100 mg, for muscle pain, take 1 tablet at night"
 */
export function parseCaregiverTeachSpeech(transcript: string): ParsedCaregiverTeach {
  const text = transcript.trim();
  const lower = text.toLowerCase();

  // Extract dosage (e.g. "100 mg", "500mg", "5 mg", "75 mg", "40 mg") — never invent a default dosage
  const dosageMatch = text.match(/(\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g))/i);
  const dosage = dosageMatch ? dosageMatch[1].replace(/\s+/g, ' ').trim() : '';

  // Extract medicine name: look after "this is" / "yeh" / "medicine" or first capitalized/brand token
  let name = '';
  const afterThisIs = text.match(/(?:this is|yeh|medicine is|tablet is|called|naam)\s+([a-zA-Z0-9\-]+(?:\s+[a-zA-Z0-9\-]+)?)/i);
  if (afterThisIs && afterThisIs[1]) {
    name = afterThisIs[1]
      .replace(/\b(tablet|goli|medicine|hai|for|and|with)\b/gi, '')
      .trim();
  } else {
    const brandGuess = text.match(/\b([A-Za-z]+(?:-[A-Za-z0-9]+)+)\b/);
    if (brandGuess) {
      name = brandGuess[1];
    } else {
      const firstWords = text.split(/[,.]/)[0].trim().split(/\s+/).slice(0, 2).join(' ');
      if (firstWords) name = firstWords;
    }
  }
  if (!name) name = 'Scanned Medicine';

  // Extract slot & scheduled time
  let slot: DoseSlot = 'Afternoon';
  let scheduledTime = '2:00 PM';
  if (/\b(morning|subah|breakfast|sakal|9\s*am)\b/i.test(lower)) {
    slot = 'Morning';
    scheduledTime = '9:00 AM';
  } else if (/\b(night|raat|dinner|bedtime|sleep|9\s*pm)\b/i.test(lower)) {
    slot = 'Night';
    scheduledTime = '9:00 PM';
  } else if (/\b(afternoon|dupar|dophar|lunch|2\s*pm)\b/i.test(lower)) {
    slot = 'Afternoon';
    scheduledTime = '2:00 PM';
  }

  // Extract purpose ("for muscle pain", "for fever", "dard ke liye")
  let purpose = 'Doctor Prescribed Care';
  const forMatch = text.match(/(?:for|ke liye|sathi)\s+([a-zA-Z\s]{3,35})(?:,|\.|$|take|at|in)/i);
  if (forMatch && forMatch[1]) {
    purpose = forMatch[1].trim();
  } else if (/\b(pain|dard|ache|swelling)\b/i.test(lower)) {
    purpose = 'Pain & Muscle Relief';
  } else if (/\b(bp|pressure)\b/i.test(lower)) {
    purpose = 'Blood Pressure Control';
  } else if (/\b(sugar|diabetes)\b/i.test(lower)) {
    purpose = 'Blood Sugar Control';
  } else if (/\b(fever|bukhar)\b/i.test(lower)) {
    purpose = 'Fever & Inflammation';
  }

  // Extract dose instruction ("1 tablet", "half tablet", "2 tablets")
  const qtyMatch = text.match(/(\d+|one|two|half)\s*(?:tablet|tablets|goli|capsule|pill)/i);
  const qtyText = qtyMatch ? qtyMatch[0] : '1 tablet';
  const doseInstruction = `${qtyText} in the ${slot.toLowerCase()} with water`;

  const baseTokens = name
    .toLowerCase()
    .split(/[\s\-]+/)
    .filter((t) => t.length >= 2);
  const aliases = Array.from(
    new Set([
      name.toLowerCase(),
      ...baseTokens,
      purpose.toLowerCase().split(' ')[0],
      slot.toLowerCase(),
    ])
  ).filter(Boolean);

  return {
    name,
    dosage,
    purpose,
    slot,
    scheduledTime,
    doseInstruction,
    aliases,
  };
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (max !== min) {
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s, v };
}

/**
 * Extracts a visual signature (color, HSV profile, edge pattern density, and thumbnail)
 * from the center region of the live camera/canvas frame so the app remembers what the strip looks like.
 */
export function extractVisualSignatureFromCanvas(canvas: HTMLCanvasElement): {
  stripColor: StripColor;
  stripLabel: string;
  visualSignature: VisualSignature;
} {
  const ctx = canvas.getContext('2d');
  const w = canvas.width || 900;
  const h = canvas.height || 520;

  if (!ctx) {
    return {
      stripColor: 'red',
      stripLabel: 'Red/Metallic Strip',
      visualSignature: {
        dominantColorLabel: 'Red / Metallic Foil',
        patternSummary: 'Blister foil grid pattern',
        avgH: 10,
        avgS: 0.65,
        avgV: 0.72,
      },
    };
  }

  // Sample center 50% where caregiver holds the strip
  const sx = Math.floor(w * 0.25);
  const sy = Math.floor(h * 0.2);
  const sw = Math.floor(w * 0.5);
  const sh = Math.floor(h * 0.6);
  const data = ctx.getImageData(sx, sy, sw, sh).data;

  let hSum = 0;
  let sSum = 0;
  let vSum = 0;
  let blueCount = 0;
  let redCount = 0;
  let whiteCount = 0;
  let edgeChanges = 0;
  let samples = 0;

  for (let i = 0; i < data.length - 16; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const { h: hv, s: sv, v: vv } = rgbToHsv(r, g, b);
    hSum += hv;
    sSum += sv;
    vSum += vv;
    samples++;

    if (hv >= 190 && hv <= 255 && sv >= 0.3 && vv >= 0.25) blueCount++;
    else if ((hv <= 25 || hv >= 335) && sv >= 0.32 && vv >= 0.25) redCount++;
    else if (sv <= 0.22 && vv >= 0.65) whiteCount++;

    const lum1 = 0.299 * r + 0.587 * g + 0.114 * b;
    const lum2 = 0.299 * data[i + 12] + 0.587 * data[i + 13] + 0.114 * data[i + 14];
    if (Math.abs(lum1 - lum2) > 22) edgeChanges++;
  }

  const avgH = samples ? Math.round(hSum / samples) : 0;
  const avgS = samples ? Number((sSum / samples).toFixed(2)) : 0.4;
  const avgV = samples ? Number((vSum / samples).toFixed(2)) : 0.6;

  let stripColor: StripColor = 'white';
  let dominantColorLabel = 'White / Silver Foil';
  if (redCount >= blueCount && redCount >= whiteCount) {
    stripColor = 'red';
    dominantColorLabel = 'Red / Orange Foil';
  } else if (blueCount >= redCount && blueCount >= whiteCount) {
    stripColor = 'blue';
    dominantColorLabel = 'Blue / Teal Foil';
  }

  const edgeRatio = samples ? edgeChanges / samples : 0.15;
  const patternSummary =
    edgeRatio > 0.22
      ? 'High-contrast printed text + blister tablet grid'
      : edgeRatio > 0.1
      ? 'Uniform metallic blister pack with printed band'
      : 'Smooth tablet strip surface';

  // Generate compact thumbnail + 72-D visual fingerprint for memory matching
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 180;
  thumbCanvas.height = 104;
  const tCtx = thumbCanvas.getContext('2d');
  tCtx?.drawImage(canvas, 0, 0, 180, 104);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.7);
  const fingerprint = computeVisualFingerprint(canvas);

  return {
    stripColor,
    stripLabel:
      stripColor === 'red'
        ? 'Red Strip'
        : stripColor === 'blue'
        ? 'Blue Strip'
        : 'White Strip',
    visualSignature: {
      dominantColorLabel,
      patternSummary,
      avgH,
      avgS,
      avgV,
      thumbnailDataUrl,
      fingerprint,
    },
  };
}

/**
 * Helper to create a complete PrescriptionItem from caregiver voice + live camera capture.
 */
const GENERIC_PACKAGING_WORDS = new Set([
  'TABLETS', 'TABLET', 'CAPSULES', 'CAPSULE', 'EACH', 'CONTAINS', 'COATED', 'FILM',
  'STORE', 'PLACE', 'DRY', 'PROTECTED', 'LIGHT', 'MOISTURE', 'KEEP', 'OUT', 'REACH',
  'CHILDREN', 'DOSAGE', 'DIRECTED', 'PHYSICIAN', 'INDIA', 'MADE', 'MARKETED', 'MFG',
  'EXP', 'BATCH', 'MRP', 'INCL', 'ALL', 'TAXES', 'PER', 'TABS', 'CAPS', 'PVT', 'LTD',
  'PRIVATE', 'LIMITED', 'HEALTHCARE', 'PHARMA', 'PHARMACEUTICALS', 'LABORATORIES',
  'REGD', 'OFF', 'ROAD', 'ESTATE', 'DIST', 'INDIA', 'SCHEDULE', 'CAUTION', 'PRESCRIPTION',
]);

export function buildTaughtPrescriptionItem(
  parsed: ParsedCaregiverTeach,
  visual: {
    stripColor: StripColor;
    stripLabel: string;
    visualSignature: VisualSignature;
  },
  ocrText: string
): PrescriptionItem {
  const expanded = ocrText
    .toUpperCase()
    .replace(/([A-Z]{3,})(\d+(?:\.\d+)?(?:MG|MCG|ML|IU|G)\b)/g, '$1 $2');
  const extraOcrTokens = expanded
    .split(/[^A-Z0-9\-]+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 3 && !GENERIC_PACKAGING_WORDS.has(t))
    .slice(0, 24);

  return {
    id: `med-taught-${Date.now()}`,
    name: parsed.name,
    dosage: parsed.dosage,
    stripColor: visual.stripColor,
    stripLabel: visual.stripLabel,
    slot: parsed.slot,
    scheduledTime: parsed.scheduledTime,
    status: 'PENDING',
    purpose: parsed.purpose,
    doseInstruction: parsed.doseInstruction,
    aliases: Array.from(new Set([...parsed.aliases, visual.stripColor])),
    ocrKeywords: Array.from(
      new Set(
        [
          parsed.name.toUpperCase(),
          parsed.dosage ? parsed.dosage.toUpperCase() : '',
          ...extraOcrTokens,
        ].filter(Boolean)
      )
    ),
    spokenHintHiEn: `${parsed.slot} ki ${visual.stripLabel} ${parsed.name} ${parsed.dosage} (${parsed.purpose})`,
    spokenHintMrEn: `${parsed.slot} chi ${visual.stripLabel} ${parsed.name} ${parsed.dosage} (${parsed.purpose})`,
    spokenHintHi: `${parsed.name} ${parsed.dosage} (${visual.stripLabel})`,
    visualSignature: visual.visualSignature,
  };
}
