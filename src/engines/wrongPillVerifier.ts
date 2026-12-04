import { PrescriptionItem, StripColor } from '../data/prescriptions';
import { extractVisualSignatureFromCanvas } from './caregiverTeachEngine';
import { compareVisualFingerprints } from './visualFingerprint';
import { readLabel, sharpnessScore, brightnessScore, DetectedOcrLine } from './ocrEngine';
import {
  strengthConflict,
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
  annotatedImage?: string;
  detectedLines?: DetectedOcrLine[];
}

const TOKEN_STOPWORDS = new Set([
  'TABLETS', 'TABLET', 'CAPSULES', 'CAPSULE', 'EACH', 'CONTAINS', 'COATED', 'FILM',
  'STORE', 'PLACE', 'DRY', 'PROTECTED', 'LIGHT', 'MOISTURE', 'KEEP', 'OUT', 'REACH',
  'CHILDREN', 'DOSAGE', 'DIRECTED', 'PHYSICIAN', 'INDIA', 'MADE', 'MARKETED', 'MFG',
  'EXP', 'BATCH', 'MRP', 'INCL', 'ALL', 'TAXES', 'PER', 'TABS', 'CAPS', 'PVT', 'LTD',
  'USP', 'IP', 'BP', 'HYDROCHLORIDE', 'BESYLATE', 'EXCIPIENTS', 'CIPLA', 'PHARMA',
  'UNCOATED', 'GASTRO', 'RESISTANT', 'ENTERIC', 'IPCA', 'LIMITED',
]);

function extractCompareTokens(text: string): Set<string> {
  const expanded = text
    .toUpperCase()
    .replace(/([A-Z]{3,})(\d+(?:\.\d+)?(?:MG|MCG|ML|IU|G)\b)/g, '$1 $2');
  const set = new Set<string>();
  for (const raw of expanded.split(/[^A-Z0-9\-]+/)) {
    const clean = raw.replace(/^-+|-+$/g, '');
    if (clean.length >= 3 && !TOKEN_STOPWORDS.has(clean) && !/^\d+$/.test(clean)) {
      set.add(clean);
    }
  }
  return set;
}

function tokenOverlapScore(liveSet: Set<string>, targetSet: Set<string>): { overlap: number; jaccard: number } {
  if (!liveSet.size || !targetSet.size) return { overlap: 0, jaccard: 0 };
  let overlap = 0;
  for (const tok of liveSet) {
    if (targetSet.has(tok)) overlap++;
  }
  const union = new Set([...liveSet, ...targetSet]).size;
  return { overlap, jaccard: overlap / Math.max(1, union) };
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
 * Generic, Zero-Hardcoded-Pill Strip Verification using PP-OCRv4 + Canonical Salt/Brand Match + Token Jaccard:
 *  1. Only aborts early if pitch-black (bright < 18); otherwise ALWAYS runs PP-OCRv4 (which has CLAHE glare flattening).
 *  2. Compares canonical detected salts & brand strictly against target's canonical salts & brand (never raw noise!).
 *  3. Uses PP-OCRv4 token overlap as a zero-DB confirmation/rejection signal for any strip worldwide.
 */
export async function verifyHeldStripAgainstTarget(
  canvas: HTMLCanvasElement,
  target: PrescriptionItem,
  allPrescriptions: PrescriptionItem[],
  lang: SupportedLanguage = 'en-IN',
  hd = false
): Promise<HeldStripVerificationResult> {
  const w = canvas.width || 1280;
  const h = canvas.height || 720;
  const sharp = sharpnessScore(canvas, w, h);
  const bright = brightnessScore(canvas, w, h);

  if (bright < 18) {
    return {
      passedClarityCheck: false,
      isWrongMedicine: false,
      detectedColorLabel: 'Unclear',
      detectedStripColor: target.stripColor,
      identification: null,
      matchedPrescription: null,
      hsvDistance: 1.0,
      confidence: 0.45,
      verdictSpeech:
        lang === 'hi-IN'
          ? 'कैमरा बहुत अंधेरा है। कृपया रोशनी में पत्ता सीधा रखकर दोबारा "चेक" बोलें।'
          : lang === 'mr-IN'
          ? 'कॅमेरा खूप अंधारात आहे. कृपया प्रकाशात पाकीट सरळ धरून पुन्हा "चेक" बोला.'
          : 'The camera image is too dark to read safely. Please hold the strip under light and say Check again.',
    };
  }

  const [ocrRes, liveVisual] = await Promise.all([
    readLabel(canvas, bright, hd),
    Promise.resolve(extractVisualSignatureFromCanvas(canvas)),
  ]);

  if (!ocrRes.text.trim() && sharp < 10) {
    return {
      passedClarityCheck: false,
      isWrongMedicine: false,
      detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
      detectedStripColor: liveVisual.stripColor,
      identification: null,
      matchedPrescription: null,
      hsvDistance: 1.0,
      confidence: 0.5,
      annotatedImage: ocrRes.annotatedImage,
      detectedLines: ocrRes.detectedLines,
      verdictSpeech:
        lang === 'hi-IN'
          ? 'कैमरा थोड़ा धुंधला है, छोटे अक्षर नहीं पढ़ पा रही। कृपया पत्ता सीधा पकड़कर दोबारा "चेक" बोलें।'
          : lang === 'mr-IN'
          ? 'कॅमेरा थोडा अस्पष्ट आहे, लहान अक्षरे वाचता येत नाहीत. कृपया पाकीट स्थिर धरून पुन्हा "चेक" बोला.'
          : 'The camera image is too blurry to read the small print safely. Please hold the strip steady and say Check again.',
    };
  }

  let identification = identifyFromLabel(ocrRes.text, '', ocrRes.trustedWords);
  identification = await refineUnknownSaltsOnline(identification);

  // Extract target's clean canonical salts from its stored OCR keywords + name
  const targetId = identifyFromLabel(`${target.name} ${target.ocrKeywords.join(' ')}`);
  const detectedSalts = identification.salts.map((s) => s.name);
  const targetSalts = targetId.salts.map((s) => s.name);

  let labelComparison = isSameMedicine(
    { brandName: identification.brandName, saltNames: detectedSalts },
    { brandName: targetId.brandName || target.name, saltNames: targetSalts }
  );

  // Zero-DB PP-OCRv4 token Jaccard check (confirms same strip even if 1 salt was covered by a thumb!)
  const liveTokens = extractCompareTokens(ocrRes.text);
  const targetTokens = extractCompareTokens(`${target.name} ${target.ocrKeywords.join(' ')}`);
  const tokMatch = tokenOverlapScore(liveTokens, targetTokens);
  if (labelComparison === 'UNKNOWN') {
    if (tokMatch.overlap >= 2 && tokMatch.jaccard >= 0.14) {
      labelComparison = 'SAME';
    } else if (
      (identification.brandName || detectedSalts.length > 0) &&
      liveTokens.size >= 3 &&
      targetTokens.size >= 3 &&
      tokMatch.overlap === 0
    ) {
      labelComparison = 'DIFFERENT';
    }
  }

  // Strength guard: same drug but a different strength (e.g. 10 mg held, 5 mg prescribed) is NOT a match.
  const strengthMismatch = labelComparison === 'SAME' && strengthConflict(target.dosage, identification.salts);
  if (strengthMismatch) labelComparison = 'DIFFERENT';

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

  // Zero-Hallucination Safety Rule:
  // ONLY declare "Wrong Medicine" when PP-OCRv4 actually confirms a DIFFERENT medicine (never guess from room lighting/HSV alone!).
  const isWrongMedicine = labelComparison === 'DIFFERENT';

  if (labelComparison === 'UNKNOWN') {
    return {
      passedClarityCheck: false,
      isWrongMedicine: false,
      detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
      detectedStripColor: liveVisual.stripColor,
      identification,
      matchedPrescription: null,
      hsvDistance,
      confidence: 0.55,
      annotatedImage: ocrRes.annotatedImage,
      detectedLines: ocrRes.detectedLines,
      verdictSpeech:
        lang === 'hi-IN'
          ? 'पत्ते पर दवा या कंपनी का नाम साफ़ नहीं दिखा। कृपया पूरे पत्ते का साफ़ व्यू दिखाएं या HD Photo अपलोड करके दोबारा "चेक" करें।'
          : lang === 'mr-IN'
          ? 'पाकिटावर औषधाचे किंवा कंपनीचे नाव स्पष्ट दिसले नाही. कृपया पूर्ण पाकीट दाखवा किंवा HD Photo अपलोड करून पुन्हा "चेक" करा.'
          : 'I could not see the medicine or company name clearly on this strip. Please show the full package view or upload an HD photo, then say Check again.',
    };
  }

  if (isWrongMedicine) {
    const firstSalt = identification.salts[0];
    const detectedLabel = strengthMismatch && firstSalt
      ? `${firstSalt.name}${firstSalt.strength ? ` ${firstSalt.strength}` : ''} (a different strength)`
      : identification.brandName ||
        firstSalt?.name ||
        'a different medicine';

    const otherMed =
      allPrescriptions.find((p) => {
        if (p.id === target.id) return false;
        const pId = identifyFromLabel(`${p.name} ${p.ocrKeywords.join(' ')}`);
        return (
          isSameMedicine(
            { brandName: identification.brandName, saltNames: detectedSalts },
            { brandName: pId.brandName || p.name, saltNames: pId.salts.map((s) => s.name) }
          ) === 'SAME'
        );
      }) || null;

    const targetHint = target.elderNickname
      ? `"${target.elderNickname}" (${target.name} - ${target.stripLabel})`
      : `${target.name} ${target.dosage} (${target.stripLabel})`;

    const speech =
      lang === 'hi-IN'
        ? `रुकिए! यह गोली मत लीजिए। यह आपकी ${targetHint} नहीं है—यह ${detectedLabel} लग रही है। कृपया सही पत्ता दिखाकर दोबारा "चेक" बोलिए।`
        : lang === 'mr-IN'
        ? `थांबा! ही गोळी घेऊ नका. ही तुमची ${targetHint} नाही — ही ${detectedLabel} दिसत आहे. कृपया योग्य पाकीट दाखवून पुन्हा "चेक" बोला.`
        : `STOP! Do not take this tablet. This is NOT your scheduled ${targetHint}. It looks like ${detectedLabel}. Please pick up the right strip and say Check again.`;

    return {
      passedClarityCheck: true,
      isWrongMedicine: true,
      detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
      detectedStripColor: liveVisual.stripColor,
      identification,
      matchedPrescription: otherMed,
      hsvDistance,
      confidence: Math.max(0.86, identification.confidence),
      verdictSpeech: speech,
      annotatedImage: ocrRes.annotatedImage,
      detectedLines: ocrRes.detectedLines,
    };
  }

  const truthDesc = describeIdentification(identification, lang);
  const speech =
    lang === 'hi-IN'
      ? `बिल्कुल सही! यह ${target.name} ${target.dosage} (${target.stripLabel}) है। ${truthDesc ? truthDesc + ' ' : ''}${target.doseInstruction || 'पानी के साथ 1 गोली ले सकते हैं।'} लेने के बाद बताइएगा, या कोई तकलीफ़ हो तो तुरंत बोलिएगा।`
      : lang === 'mr-IN'
      ? `बरोबर! हे ${target.name} ${target.dosage} (${target.stripLabel}) आहे. ${truthDesc ? truthDesc + ' ' : ''}${target.doseInstruction || 'पाण्यासोबत १ गोळी घेऊ शकता.'} घेतल्यानंतर सांगा, किंवा काही त्रास वाटल्यास लगेच सांगा.`
      : `Verified! Yes, this is ${target.name} ${target.dosage} (${target.stripLabel}). ${truthDesc ? truthDesc + ' ' : ''}${target.doseInstruction || 'You can take 1 tablet now with water.'} Tell me after taking it, or if you feel any discomfort.`;

  return {
    passedClarityCheck: true,
    isWrongMedicine: false,
    detectedColorLabel: liveVisual.visualSignature.dominantColorLabel,
    detectedStripColor: liveVisual.stripColor,
    identification,
    matchedPrescription: target,
    hsvDistance,
    confidence: Math.max(0.9, identification.confidence),
    verdictSpeech: speech,
    annotatedImage: ocrRes.annotatedImage,
    detectedLines: ocrRes.detectedLines,
  };
}
