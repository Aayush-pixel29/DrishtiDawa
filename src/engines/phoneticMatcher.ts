import { PrescriptionItem } from '../data/prescriptions';
import { normalizeIndicForParsing } from './indicNormalizer';

export type VoiceIntentType =
  | 'IDENTIFY_PILL'
  | 'WHICH_PILL'
  | 'CONFIRM_TAKEN'
  | 'TAKEN_WITH_SYMPTOM'
  | 'REPORT_SYMPTOM'
  | 'YES'
  | 'NO'
  | 'REPEAT_LOUDER'
  | 'SNOOZE'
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
  'discomfort',
  'unwell',
  'not feeling well',
  'not well',
  'feeling bad',
  'sick',
  'tabiyat kharab',
  'accha nahi',
  'acha nahi',
  'achha nahi',
  'achha nahin',
  'achchha nahi',
  'achchha nahin',
  'thik nahi',
  'theek nahi',
  'thik nahin',
  'theek nahin',
  'bechaini',
  'sweating',
  'pasina',
  'chest',
  'seene',
  'seena',
  'hurts',
  'hurt',
  'breathless',
  'breathing',
  'behosh',
  'faint',
  'vomiting',
  'चक्कर',
  'घबराहट',
  'दर्द',
  'उल्टी',
  'सांस',
  'सीने',
  'बेचैनी',
  'कमज़ोरी',
  'दुखतंय',
  'गरगरतंय',
  'मळमळतंय',
  'धाप',
  'अच्छा नहीं',
  'ठीक नहीं',
  'तबीयत खराब',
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
  'le li hai',
  'kha li',
  'kha li hai',
  'kha liya',
  'khayi',
  'khayi hai',
  'khai',
  'khai hai',
  'khaya',
  'dawa li',
  'goli li',
  'pi li',
  'taken',
  'took',
  'took it',
  'took my',
  'had my',
  'finished',
  'ghetli',
  'ghetla',
  'done',
  'swallowed',
  'खा ली',
  'खा ली है',
  'खाई',
  'खा लिया',
  'खाया',
  'ले ली',
  'ले ली है',
  'ले लिया',
  'पी ली',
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

const WHICH_TRIGGER_WORDS = [
  'kaunsi',
  'konsi',
  'which',
  'kuthli',
  'konchi',
  'konti',
  'leni hai',
  'table par',
  'which tablet',
  'which pill',
  'which medicine',
  'kaun si',
  'koun si',
  'कौन सी',
  'कोणती',
];

const CHECK_TRIGGER_WORDS = [
  'check',
  'scan',
  'verify',
  'dekho',
  'retry',
  'rescan',
  'again',
  'phir se',
  'dobara',
  'sahi goli',
  'check karo',
  'scan karo',
  'चेक',
  'चेक करो',
  'स्कैन',
  'स्कैन करो',
  'देखो',
  'सही गोली',
];

const SNOOZE_KEYWORDS = [
  'snooze',
  'later',
  '10 minutes',
  'ten minutes',
  'ten minute',
  'das minute',
  'thodi der',
  'baad mein',
  'baad me',
  'not now',
  'thoda time',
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
    const cand = normalizeIndicForParsing(rawCand).toLowerCase().replace(/\s+/g, ' ').trim();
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

// ---------------------------------------------------------------------------
// Safety guards for dose-logging and symptom alerts.
// Fuzzy keyword matching alone is unsafe in a medication context:
//  - "I did NOT take it" / "which pill should I take?" must never log a dose as taken
//  - "main" (Hindi "I") must never fuzzy-match "pain"; "chakkar nahi" must never alert the family
// ---------------------------------------------------------------------------
const NEGATION_TOKENS = new Set([
  'not', 'never', 'no', "n't", 'havent', "haven't", 'hasnt', "hasn't", 'didnt', "didn't", 'dont', "don't",
  'nahi', 'nahin', 'nahee', 'nai', 'nako', 'na', 'mat', 'nahi.', 'नहीं', 'नही', 'नको', 'नाही', 'मत',
]);
const FUTURE_OR_QUESTION_TOKENS = new Set([
  'will', 'shall', 'should', 'did', 'later', 'yet', 'which', 'what', 'when', 'konsi', 'kaunsi', 'kaun', 'kya', 'konti',
  'kuthli', 'kay', 'baad', 'nantar', 'khani', 'leni', 'ghyaychi', 'lenge', 'khayenge',
  'कौन', 'कौनसी', 'क्या', 'कोणती', 'काय', 'खानी', 'लेनी', 'घ्यायची',
]);
const tokenize = (text: string): string[] =>
  normalizeIndicForParsing(text.toLowerCase())
    .replace(/[?.,!;:]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

function phraseStartIndexes(tokens: string[], phrase: string, thr = 0.8): number[] {
  const parts = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  const out: number[] = [];
  for (let i = 0; i + parts.length <= tokens.length; i++) {
    if (parts.every((w, k) => levenshteinSimilarity(tokens[i + k], w) >= thr)) out.push(i);
  }
  return out;
}

/** True when the utterance is a question, a future/hypothetical, or a negation adjacent to the "taken" phrase. */
function takenClaimIsBlocked(utterance: string, matchedKeyword: string): { blocked: boolean; negated: boolean } {
  const tokens = tokenize(utterance);
  const tokenSet = new Set(tokens);
  // "khali" (empty stomach / empty strip) fuzzy-matches "khai" (ate) — block unless explicit dose-taken verb exists
  if (
    (tokenSet.has('khali') || tokenSet.has('खाली')) &&
    !['li', 'liya', 'leliya', 'khayi', 'khaya', 'ghetli', 'ghetla', 'took', 'taken', 'swallowed'].some((w) =>
      tokenSet.has(w)
    )
  ) {
    return { blocked: true, negated: false };
  }
  const asQuestion = /\?\s*$/.test(utterance.trim()) || tokens.some((t) => FUTURE_OR_QUESTION_TOKENS.has(t));
  const starts = phraseStartIndexes(tokens, matchedKeyword, 0.75);
  const len = matchedKeyword.split(/\s+/).length;
  let negated = false;
  for (const i of starts) {
    for (let k = Math.max(0, i - 4); k < i; k++) if (NEGATION_TOKENS.has(tokens[k])) negated = true;
    for (let k = i + len; k <= Math.min(tokens.length - 1, i + len + 1); k++) {
      if (NEGATION_TOKENS.has(tokens[k])) negated = true; // "ghetli nahi", "khayi hi nahi"
    }
  }
  return { blocked: asQuestion || negated, negated };
}

const INHERENT_DISTRESS_PHRASES = new Set([
  'not feeling well',
  'not well',
  'accha nahi',
  'acha nahi',
  'achha nahi',
  'achha nahin',
  'achchha nahi',
  'achchha nahin',
  'thik nahi',
  'theek nahi',
  'thik nahin',
  'theek nahin',
  'अच्छा नहीं',
  'ठीक नहीं',
]);

/** A symptom word only counts if it is a real token (short words) and is not negated ("chakkar nahi", "no pain"). */
function symptomIsGenuine(utterance: string, matchedKeyword: string): boolean {
  const tokens = tokenize(utterance);
  const kw = matchedKeyword.toLowerCase();
  const exact = tokens.map((t, i) => (t === kw ? i : -1)).filter((i) => i >= 0);
  const starts = kw.length <= 5 ? exact : phraseStartIndexes(tokens, kw, 0.8);
  if (!starts.length) return false;
  if (INHERENT_DISTRESS_PHRASES.has(kw)) {
    // Do not escalate app/camera/photo complaints like "scanner theek nahi hai" as medical emergencies
    if (/\b(scanner|camera|photo|image|app|screen|phone|mic|audio|strip|patti)\b/i.test(utterance)) {
      return false;
    }
    return true;
  }
  const len = kw.split(/\s+/).length;
  return starts.some((i) => {
    const before = tokens.slice(Math.max(0, i - 2), i);
    const after = tokens.slice(i + len, i + len + 2);
    return !before.some((t) => NEGATION_TOKENS.has(t)) && !after.some((t) => NEGATION_TOKENS.has(t));
  });
}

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
  const rawSymptom = bestFuzzyMatchAgainstList(clean, SYMPTOM_KEYWORDS, 0.74);
  const symptomMatch =
    rawSymptom.matched && symptomIsGenuine(clean, rawSymptom.matched) ? rawSymptom : { matched: null, score: 0 };
  const rawTaken = bestFuzzyMatchAgainstList(clean, TAKEN_KEYWORDS, 0.76);
  const takenGuard = rawTaken.matched
    ? takenClaimIsBlocked(clean, rawTaken.matched)
    : { blocked: false, negated: false };
  const takenMatch = takenGuard.blocked ? { matched: null, score: 0 } : rawTaken;
  // "I did not take it yet" is not a dose, not a command, and not a symptom: ask again, log nothing.
  if (takenGuard.negated && !symptomMatch.matched) {
    return { intent: 'UNKNOWN', matchedPrescription: null, matchedSymptom: null, matchedKeywords: [], fuzzyScore: 0.4 };
  }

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

  // 3. Check if patient asks to repeat louder ("Sunai nahi diya, phir se bolo")
  // UNLESS explicit scan/check words are present ("dobara check karo" -> scan, not repeat!)
  const repeatMatch = bestFuzzyMatchAgainstList(clean, REPEAT_KEYWORDS, 0.78);
  const explicitScanWords = /\b(check|scan|verify|dekho|rescan|cheque)\b|चेक|स्कैन|जांच|देखो/i.test(clean);
  if (repeatMatch.matched && !explicitScanWords) {
    return {
      intent: 'REPEAT_LOUDER',
      matchedPrescription: activeScheduledMed || null,
      matchedSymptom: null,
      matchedKeywords: [repeatMatch.matched],
      fuzzyScore: repeatMatch.score,
    };
  }

  const snoozeMatch = bestFuzzyMatchAgainstList(clean, SNOOZE_KEYWORDS, 0.8);
  if (snoozeMatch.matched) {
    return {
      intent: 'SNOOZE',
      matchedPrescription: bestMed || activeScheduledMed || null,
      matchedSymptom: null,
      matchedKeywords: [snoozeMatch.matched],
      fuzzyScore: snoozeMatch.score,
    };
  }

  // 4. "Table par konsi goli leni hai?" or "Sahi goli check karo" MUST beat generic YES/NO words like "sahi" / "ok"!
  const whichTrigger = bestFuzzyMatchAgainstList(clean, WHICH_TRIGGER_WORDS, 0.74);
  const checkTrigger = bestFuzzyMatchAgainstList(clean, CHECK_TRIGGER_WORDS, 0.74);
  if (whichTrigger.matched && !checkTrigger.matched) {
    return {
      intent: 'WHICH_PILL',
      matchedPrescription: bestMed || activeScheduledMed || prescriptions.find((p) => p.status === 'PENDING') || prescriptions[0] || null,
      matchedSymptom: null,
      matchedKeywords: [
        ...(matchedMedKeyword ? [matchedMedKeyword] : []),
        whichTrigger.matched,
      ],
      fuzzyScore: Math.max(bestMedScore, whichTrigger.score),
    };
  }

  if (bestMed || checkTrigger.matched) {
    return {
      intent: 'IDENTIFY_PILL',
      matchedPrescription: bestMed || activeScheduledMed || prescriptions[0] || null,
      matchedSymptom: null,
      matchedKeywords: [
        ...(matchedMedKeyword ? [matchedMedKeyword] : []),
        ...(checkTrigger.matched ? [checkTrigger.matched] : []),
      ],
      fuzzyScore: Math.max(bestMedScore, checkTrigger.score || 0.86),
    };
  }

  // 5. Check for standalone YES / NO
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

  return {
    intent: 'UNKNOWN',
    matchedPrescription: null,
    matchedSymptom: null,
    matchedKeywords: [],
    fuzzyScore: 0.4,
  };
}
