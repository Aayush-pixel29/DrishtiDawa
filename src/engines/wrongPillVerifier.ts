import { PrescriptionItem, StripColor } from '../data/prescriptions';
import { extractVisualSignatureFromCanvas } from './caregiverTeachEngine';
import { compareVisualFingerprints } from './visualFingerprint';
import { readLabel, sharpnessScore, brightnessScore } from './ocrEngine';
import {
  identifyFromLabel,
  refineUnknownSaltsOnline,
  isSameMedicine,
  describeIdentification,
  DrugIdentification,
} from './drugIntelligence';
import { SupportedLanguage } from './voiceEngine';

export interface HeldStripVerificationResult {
  passedClarityCheck: boolean;
  isWrongMedicine: boolean;
  detectedColorLabel: string;
  detectedStripColor: StripColor;
  identification: DrugIdentification | null;
  matchedPrescription: PrescriptionItem | null;
  hsvDistance: number;
  confidence: number;
  verdictSpeech: string;
}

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
 * Generic, Zero-Hardcoded-Pill Strip Verification:
 *  1. Checks real Laplacian sharpness & brightness on the guide box.
 *  2. Runs warm Tesseract.js v7 label OCR (with contrast stretch + auto-invert) + generic salt/INN identification.
 *  3. Compares detected salts/brand + HSV visual signature against the scheduled target medicine.
 *  4. Detects WRONG MEDICINE if either the printed salts/brand OR the strip color/HSV clearly conflict!
 */
export async function verifyHeldStripAgainstTarget(
  canvas: HTMLCanvasElement,
  target: PrescriptionItem,
  allPrescriptions: PrescriptionItem[],
  lang: SupportedLanguage = 'en-IN'
): Promise<HeldStripVerificationResult> {
  const w = canvas.width || 1280;
  const h = canvas.height || 720;
  const sharp = sharpnessScore(canvas, w, h);
  const bright = brightnessScore(canvas, w, h);

  if (bright < 42 || sharp < 18) {
    return {
      passedClarityCheck: false,
      isWrongMedicine: false,
      detectedColorLabel: 'Unclear',
      detectedStripColor: target.stripColor,
      identification: null,
      matchedPrescription: null,
      hsvDistance: 1.0,
      confidence: 0.52,
      verdictSpeech:
        lang === 'hi-IN'
          ? 'कैमरा थोड़ा धुंधला या अंधेरा है। मैं अंदाज़े से दवा नहीं बताऊँगी। कृपया रोशनी में पत्ता सीधा रखकर दोबारा "चेक" बोलें।'
          : 'The camera image is too dim or blurry to read the small print safely. I will never guess. Please hold the strip steady under good light and say Check again.',
    };
  }

  const [ocrRes, liveVisual] = await Promise.all([
    readLabel(canvas, bright),
    Promise.resolve(extractVisualSignatureFromCanvas(canvas)),
  ]);

  let identification = identifyFromLabel(ocrRes.text, '', ocrRes.trustedWords);
  identification = await refineUnknownSaltsOnline(identification);

  const detectedSalts = identification.salts.map((s) => s.name);
  const targetSalts = target.ocrKeywords.filter((k) => k.length >= 5);

  const labelComparison = isSameMedicine(
    { brandName: identification.brandName, saltNames: detectedSalts },
    { brandName: target.name, saltNames: targetSalts }
  );

  let hsvDistance = 0.18;
  let visualSim = 0.85;
  if (target.visualSignature?.fingerprint && liveVisual.visualSignature.fingerprint) {
    visualSim = compareVisualFingerprints(
      liveVisual.visualSignature.fingerprint,
      target.visualSignature.fingerprint
    );
    hsvDistance = Number((1 - visualSim).toFixed(3));
  } else if (target.visualSignature) {
    hsvDistance = computeCircularHsvDistance(liveVisual.visualSignature, target.visualSignature);
  } else if (liveVisual.stripColor !== target.stripColor) {
    hsvDistance = 0.62;
  }

  const isWrongMedicine =
    labelComparison === 'DIFFERENT' ||
    (labelComparison === 'UNKNOWN' && (liveVisual.stripColor !== target.stripColor || visualSim < 0.68 || hsvDistance > 0.45));

  if (isWrongMedicine) {
    const detectedLabel =
      identification.brandName ||
      identification.salts[0]?.name ||
      liveVisual.visualSignature.dominantColorLabel;

    const otherMed =
      allPrescriptions.find(
        (p) =>
          p.id !== target.id &&
          (isSameMedicine(
            { brandName: identification.brandName, saltNames: detectedSalts },
            { brandName: p.name, saltNames: p.ocrKeywords }
          ) === 'SAME' ||
            p.stripColor === liveVisual.stripColor)
      ) || null;

    const targetHint = target.elderNickname
      ? `"${target.elderNickname}" (${target.name} - ${target.stripLabel})`
      : `${target.name} ${target.dosage} (${target.stripLabel})`;

    const speech =
      lang === 'hi-IN'
        ? `रुकिए! यह गोली मत लीजिए। यह आपकी ${targetHint} नहीं है—यह ${detectedLabel} लग रही है। कृपया सही पत्ता दिखाकर दोबारा "चेक" बोलिए।`
        : `STOP! Do not take this tablet. This is NOT your scheduled ${targetHint}. It looks like ${detectedLabel}. Please pick up the right strip and say Check again.`;

    return {
      passedClarityCheck: true,
      isWrongMedicine: true,
      detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
      detectedStripColor: liveVisual.stripColor,
      identification,
      matchedPrescription: otherMed,
      hsvDistance,
      confidence: Math.max(0.84, identification.confidence),
      verdictSpeech: speech,
    };
  }

  const truthDesc = describeIdentification(identification, lang);
  // Label unreadable + colour matches != verified. Colour alone must never confirm a medicine.
  const labelUnread = labelComparison === 'UNKNOWN';
  const tentative =
    lang === 'hi-IN'
      ? `मुझे ${liveVisual.visualSignature.dominantColorLabel} रंग की पट्टी दिख रही है जो आपकी ${target.name} ${target.dosage} (${target.stripLabel}) जैसी है, लेकिन नाम साफ़ पढ़ नहीं पा रही। मैं अंदाज़े से पुष्टि नहीं करूँगी। क्या यह आपकी ${target.stripLabel} है? कृपया हाँ या ना बोलिए।`
      : `I can see a ${liveVisual.visualSignature.dominantColorLabel} strip that matches the colour of your ${target.name} ${target.dosage}, but I cannot read the printed name, so I will not confirm it. Is this your ${target.stripLabel}? Please say Yes or No.`;
  const speech =
    lang === 'hi-IN'
      ? `बिल्कुल सही! यह ${target.name} ${target.dosage} (${target.stripLabel}) है। ${truthDesc ? truthDesc + ' ' : ''}${target.doseInstruction || 'पानी के साथ 1 गोली ले सकते हैं।'} लेने के बाद बताइएगा, या कोई तकलीफ़ हो तो तुरंत बोलिएगा।`
      : `Verified! Yes, this is ${target.name} ${target.dosage} (${target.stripLabel}). ${truthDesc ? truthDesc + ' ' : ''}${target.doseInstruction || 'You can take 1 tablet now with water.'} Tell me after taking it, or if you feel any discomfort.`;

  return {
    passedClarityCheck: true,
    isWrongMedicine: false,
    detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
    detectedStripColor: liveVisual.stripColor,
    identification,
    matchedPrescription: target,
    hsvDistance,
    confidence: labelUnread
      ? Math.min(0.65, identification.confidence || 0.65)
      : Math.max(0.88, identification.confidence),
    verdictSpeech: labelUnread ? tentative : speech,
  };
}
