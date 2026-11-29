import { PrescriptionItem } from '../data/prescriptions';
import { normalizeIndicForParsing } from './indicNormalizer';

export type VoiceIntentType =
  | 'IDENTIFY_PILL'
  | 'CONFIRM_TAKEN'
  | 'TAKEN_WITH_SYMPTOM'
  | 'REPORT_SYMPTOM'
  | 'YES'
  | 'NO'
  | 'REPEAT_LOUDER'
  | 'UNKNOWN';

export interface ParsedVoiceIntent {
  intent: VoiceIntentType;
  matchedPrescription: PrescriptionItem | null;
  matchedSymptom: string | null;
  matchedKeywords: string[];
  fuzzyScore: number; // 0.0 to 1.0
}

export const SYMPTOM_KEYWORDS: string[] = [
  'chakkar',
  'dizzy',
  'dizziness',
  'dard',
  'pain',
  'nausea',
  'gabrahat',
  'ghabrahat',
  'ulti',
  'kamzori',
  'weak',
  'uneasy',
  'headache',
  'sir dard',
  'takleef',
  'चक्कर',
  'घबराहट',
  'दर्द',
];

const YES_KEYWORDS = [
  'yes',
  'haan',
  'ha',
  'ji',
  'haanji',
  'ho',
  'hoy',
  'barobar',
  'sahi',
  'correct',
  'right',
  'ok',
  'okay',
  'theek',
  'हाँ',
  'हो',
];

const NO_KEYWORDS = [
  'no',
  'nahi',
  'na',
  'nako',
  'galat',
  'wrong',
  'mat',
  'nope',
  'nahin',
  'नहीं',
  'नको',
];

const TAKEN_KEYWORDS = [
  'le li',
  'le liya',
  'leliya',
  'kha li',
  'kha liya',
  'taken',
  'took',
  'ghetli',
  'ghetla',
  'done',
  'swallowed',
  'खा ली',
  'ले ली',
  'ले लिया',
  'घेतली',
];

const REPEAT_KEYWORDS = [
  'phir se',
  'dobara',
  'sunai nahi',
  'zor se',
  'repeat',
  'pardon',
  'kya bola',
  'punha sanga',
];

const IDENTIFY_TRIGGER_WORDS = [
  'kaunsi',
  'konsi',
  'which',
  'kuthli',
  'konchi',
  'dawa',
  'goli',
  'medicine',
  'tablet',
  'pill',
  'batao',
  'check',
  'scan',
  'dekho',
  'table',
  'patti',
  'strip',
  'leni',
  'kya',
  'hai',
  'कौन सी',
  'गोली',
];

/**
 * Computes normalized Levenshtein similarity between two strings (0.0 to 1.0).
 */
export function levenshteinSimilarity(a: string, b: string): number {
  const s1 = a.trim().toLowerCase();
  const s2 = b.trim().toLowerCase();
  if (!s1.length && !s2.length) return 1.0;
  if (!s1.length || !s2.length) return 0.0;
  if (s1 === s2) return 1.0;

  const matrix: number[][] = Array.from({ length: s1.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= s2.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= s1.length; i++) {
    for (let j = 1; j <= s2.length; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  const distance = matrix[s1.length][s2.length];
  const maxLen = Math.max(s1.length, s2.length);
  return Math.max(0, 1 - distance / maxLen);
}

/**
 * Checks if any token or phrase in utterance fuzzy-matches a target keyword.
 */
function bestFuzzyMatchAgainstList(
  utterance: string,
  candidates: string[],
  threshold = 0.72
): { matched: string | null; score: number } {
  const expanded = normalizeIndicForParsing(utterance);
  const normalized = expanded
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return { matched: null, score: 0 };

  const tokens = normalized.split(' ');
  const tokenSet = new Set(tokens);
  let bestCandidate: string | null = null;
  let bestScore = 0;

  for (const rawCand of candidates) {
    const cand = rawCand.toLowerCase().trim();
    if (!cand) continue;

    // Never confuse "1 week" / "2 weeks" duration with "weak" symptom!
    if (cand === 'weak' && /\b(\d+|one|two|three|ek|do|teen)\s+weeks?\b/i.test(normalized)) {
      continue;
    }

    // Strict word-boundary match for short tokens (<=4 chars) so "have"≠"ha", "khana"≠"na", "stroke"≠"ok"
    if (cand.includes(' ') || cand.length >= 5) {
      if (normalized.includes(cand)) {
        const directScore = 0.98;
        if (directScore > bestScore) {
          bestScore = directScore;
          bestCandidate = rawCand;
        }
        continue;
      }
    } else if (tokenSet.has(cand)) {
      const directScore = cand.length >= 3 ? 0.96 : 0.92;
      if (directScore > bestScore) {
        bestScore = directScore;
        bestCandidate = rawCand;
      }
      continue;
    }

    if (cand.length <= 3) continue; // Never fuzzy-match 2-3 letter tokens against longer words

    for (let i = 0; i < tokens.length; i++) {
      if (cand === 'weak' && tokens[i] === 'week') continue;
      const tokenSim = levenshteinSimilarity(tokens[i], cand);
      if (tokenSim > bestScore) {
        bestScore = tokenSim;
        bestCandidate = rawCand;
      }
      if (i < tokens.length - 1) {
        const bigram = `${tokens[i]} ${tokens[i + 1]}`;
        const bigramSim = levenshteinSimilarity(bigram, cand);
        if (bigramSim > bestScore) {
          bestScore = bigramSim;
          bestCandidate = rawCand;
        }
      }
    }
  }

  if (bestScore >= threshold) {
    return { matched: bestCandidate, score: bestScore };
  }
  return { matched: null, score: bestScore };
}

/**
 * Strict Prescription-Locked Phonetic & Hinglish/Marathi-English Intent Parser.
 * Supports combined utterances like: "Goli le liya, par thoda chakkar aa raha hai"
 */
export function parsePatientUtterance(
  transcript: string,
  prescriptions: PrescriptionItem[],
  activeScheduledMed?: PrescriptionItem | null
): ParsedVoiceIntent {
  const clean = transcript.toLowerCase().trim();
  if (!clean) {
    return {
      intent: 'UNKNOWN',
      matchedPrescription: null,
      matchedSymptom: null,
      matchedKeywords: [],
      fuzzyScore: 0,
    };
  }

  // 1. Match against strictly locked active prescriptions
  let bestMed: PrescriptionItem | null = null;
  let bestMedScore = 0;
  let matchedMedKeyword = '';

  for (const med of prescriptions) {
    const searchPool = [med.name.toLowerCase(), med.dosage.toLowerCase(), ...med.aliases];
    const res = bestFuzzyMatchAgainstList(clean, searchPool, 0.71);
    if (res.matched && res.score > bestMedScore) {
      bestMedScore = res.score;
      bestMed = med;
      matchedMedKeyword = res.matched;
    }
  }

  // 2. Check for symptom keywords AND dose-taken keywords simultaneously
  const symptomMatch = bestFuzzyMatchAgainstList(clean, SYMPTOM_KEYWORDS, 0.74);
  const takenMatch = bestFuzzyMatchAgainstList(clean, TAKEN_KEYWORDS, 0.76);

  // Combined Step 3 Core Flow: "Goli le liya, par thoda chakkar aa raha hai"
  if (takenMatch.matched && symptomMatch.matched) {
    return {
      intent: 'TAKEN_WITH_SYMPTOM',
      matchedPrescription: bestMed || activeScheduledMed || null,
      matchedSymptom: symptomMatch.matched,
      matchedKeywords: [
        takenMatch.matched,
        symptomMatch.matched,
        ...(matchedMedKeyword ? [matchedMedKeyword] : []),
      ],
      fuzzyScore: Math.max(takenMatch.score, symptomMatch.score),
    };
  }

  if (symptomMatch.matched) {
    return {
      intent: 'REPORT_SYMPTOM',
      matchedPrescription: bestMed || activeScheduledMed || null,
      matchedSymptom: symptomMatch.matched,
      matchedKeywords: [symptomMatch.matched],
      fuzzyScore: symptomMatch.score,
    };
  }

  if (takenMatch.matched) {
    return {
      intent: 'CONFIRM_TAKEN',
      matchedPrescription: bestMed || activeScheduledMed || null,
      matchedSymptom: null,
      matchedKeywords: [takenMatch.matched, ...(matchedMedKeyword ? [matchedMedKeyword] : [])],
      fuzzyScore: Math.max(takenMatch.score, bestMedScore || 0.88),
    };
  }

  // 3. Check if elderly patient asks to repeat louder ("Sunai nahi diya, phir se bolo")
  const repeatMatch = bestFuzzyMatchAgainstList(clean, REPEAT_KEYWORDS, 0.78);
  if (repeatMatch.matched) {
    return {
      intent: 'REPEAT_LOUDER',
      matchedPrescription: activeScheduledMed || null,
      matchedSymptom: null,
      matchedKeywords: [repeatMatch.matched],
      fuzzyScore: repeatMatch.score,
    };
  }

  // 4. Check for explicit YES / NO
  const tokens = clean.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const yesMatch = bestFuzzyMatchAgainstList(clean, YES_KEYWORDS, 0.80);
  const noMatch = bestFuzzyMatchAgainstList(clean, NO_KEYWORDS, 0.80);

  if (noMatch.matched && (!bestMed || tokens.length <= 5)) {
    return {
      intent: 'NO',
      matchedPrescription: bestMed,
      matchedSymptom: null,
      matchedKeywords: [noMatch.matched],
      fuzzyScore: noMatch.score,
    };
  }

  if (yesMatch.matched && (!bestMed || tokens.length <= 5)) {
    return {
      intent: 'YES',
      matchedPrescription: bestMed || activeScheduledMed || null,
      matchedSymptom: null,
      matchedKeywords: [yesMatch.matched],
      fuzzyScore: yesMatch.score,
    };
  }

  // 5. Check for Pill Identification query ("Table par konsi goli leni hai?", "Which tablet on the table should I take?")
  const identifyTrigger = bestFuzzyMatchAgainstList(clean, IDENTIFY_TRIGGER_WORDS, 0.74);
  if (bestMed || identifyTrigger.matched) {
    return {
      intent: 'IDENTIFY_PILL',
      matchedPrescription: bestMed || activeScheduledMed || prescriptions[0] || null,
      matchedSymptom: null,
      matchedKeywords: [
        ...(matchedMedKeyword ? [matchedMedKeyword] : []),
        ...(identifyTrigger.matched ? [identifyTrigger.matched] : []),
      ],
      fuzzyScore: Math.max(bestMedScore, identifyTrigger.score || 0.86),
    };
  }

  return {
    intent: 'UNKNOWN',
    matchedPrescription: null,
    matchedSymptom: null,
    matchedKeywords: [],
    fuzzyScore: 0.4,
  };
}
