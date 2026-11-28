import { PrescriptionItem, StripColor } from '../data/prescriptions';
import { extractVisualSignatureFromCanvas } from './caregiverTeachEngine';
import { runFastOcrOnCanvas, evaluateFrameQuality } from './visionScanner';
import { lookupIndianDrugTruth, IndianDrugFact } from '../data/indianDrugKB';

export interface HeldStripVerificationResult {
  passedClarityCheck: boolean;
  isWrongMedicine: boolean;
  detectedColorLabel: string;
  detectedStripColor: StripColor;
  detectedDrugFact: IndianDrugFact | null;
  matchedPrescription: PrescriptionItem | null;
  hsvDistance: number;
  confidence: number;
  verdictSpeech: string;
}

/**
 * Circular HSV Euclidean distance between two strip visual profiles.
 */
function computeCircularHsvDistance(
  a: { avgH: number; avgS: number; avgV: number },
  b: { avgH: number; avgS: number; avgV: number }
): number {
  const rawDh = Math.abs(a.avgH - b.avgH);
  const dH = Math.min(rawDh, 360 - rawDh) / 180;
  const dS = a.avgS - b.avgS;
  const dV = a.avgV - b.avgV;
  return Number(Math.sqrt(2 * dH * dH + dS * dS + 0.5 * dV * dV).toFixed(3));
}

/**
 * Verifies a live held medicine strip against the scheduled target medicine:
 * 1. Checks frame clarity (blur/dim lighting <70% safety lock).
 * 2. Extracts live color + HSV profile + OCR + Indian Drug Knowledge Base lookup.
 * 3. Detects WRONG MEDICINE if color/HSV signature or OCR/KB drug name conflicts with target!
 */
export async function verifyHeldStripAgainstTarget(
  canvas: HTMLCanvasElement,
  target: PrescriptionItem,
  allPrescriptions: PrescriptionItem[]
): Promise<HeldStripVerificationResult> {
  const ctx = canvas.getContext('2d');
  const quality = evaluateFrameQuality(ctx, canvas.width || 720, canvas.height || 540, false);

  if (quality.isBlurry || quality.isDimLighting) {
    return {
      passedClarityCheck: false,
      isWrongMedicine: false,
      detectedColorLabel: 'Unclear',
      detectedStripColor: target.stripColor,
      detectedDrugFact: null,
      matchedPrescription: null,
      hsvDistance: 1.0,
      confidence: 0.56,
      verdictSpeech:
        'The camera image is too dim or blurry to verify safely. I will never guess your medicine. Please hold the strip steady under the room light and say Check again.',
    };
  }

  const [ocrRes, liveVisual] = await Promise.all([
    runFastOcrOnCanvas(canvas),
    Promise.resolve(extractVisualSignatureFromCanvas(canvas)),
  ]);

  const detectedDrugFact = lookupIndianDrugTruth('', ocrRes.text);

  // Check if OCR/KB identified a DIFFERENT drug from target
  const ocrMatchesDifferentDrug =
    detectedDrugFact !== null &&
    !target.name.toLowerCase().includes(detectedDrugFact.canonicalName.toLowerCase()) &&
    !detectedDrugFact.canonicalName.toLowerCase().includes(target.name.toLowerCase());

  // Check if live HSV signature or strip color conflicts with target
  let hsvDistance = 0.15;
  if (target.visualSignature) {
    hsvDistance = computeCircularHsvDistance(liveVisual.visualSignature, target.visualSignature);
  } else if (liveVisual.stripColor !== target.stripColor) {
    hsvDistance = 0.65;
  }

  const colorConflicts = liveVisual.stripColor !== target.stripColor;
  const isWrongMedicine = ocrMatchesDifferentDrug || colorConflicts || hsvDistance > 0.45;

  if (isWrongMedicine) {
    const otherMed =
      (detectedDrugFact
        ? allPrescriptions.find((p) =>
            p.name.toLowerCase().includes(detectedDrugFact.canonicalName.toLowerCase())
          )
        : null) ||
      allPrescriptions.find((p) => p.stripColor === liveVisual.stripColor && p.id !== target.id) ||
      null;

    const detectedDesc = detectedDrugFact
      ? `${detectedDrugFact.canonicalName} (${detectedDrugFact.trueMedicalPurpose})`
      : otherMed
      ? `${otherMed.name} ${otherMed.dosage} (${otherMed.stripLabel})`
      : liveVisual.visualSignature.dominantColorLabel;

    return {
      passedClarityCheck: true,
      isWrongMedicine: true,
      detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
      detectedStripColor: liveVisual.stripColor,
      detectedDrugFact,
      matchedPrescription: otherMed,
      hsvDistance,
      confidence: 0.91,
      verdictSpeech: `STOP! Do not take this tablet. This is NOT your scheduled ${target.name} ${target.dosage} (${target.stripLabel}). This looks like ${detectedDesc}. Please put this down and pick up the ${target.stripLabel} for ${target.name}.`,
    };
  }

  const truthNote = detectedDrugFact
    ? ` It is for ${detectedDrugFact.trueMedicalPurpose}.`
    : ` It is for ${target.purpose}.`;

  return {
    passedClarityCheck: true,
    isWrongMedicine: false,
    detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
    detectedStripColor: liveVisual.stripColor,
    detectedDrugFact,
    matchedPrescription: target,
    hsvDistance,
    confidence: 0.94,
    verdictSpeech: `Verified! Yes, this is ${target.name} ${target.dosage}, the ${target.stripLabel.toLowerCase()}.${truthNote} ${
      target.doseInstruction || 'You can take 1 tablet now with water.'
    } Tell me after taking it, or if you feel any dizziness or discomfort.`,
  };
}
