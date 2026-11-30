import { levenshteinSimilarity } from './phoneticMatcher';

/**
 * Medical-language layer for speech recognition.
 *
 * Browser speech recognition has no medical vocabulary, so "paralysis" can come back as
 * "palace is". We fix this two ways:
 *  1. Contextual biasing: ask the recognizer for several alternatives and pick the one that
 *     contains the most words expected at this step (see scoreAgainstVocabulary).
 *  2. Phonetic correction: compare sound-alike keys ("palace is" ≈ "paralysis").
 */

/** Light phonetic key: keeps consonant skeleton, merges sound-alike letters. */
export function phoneticKey(input: string): string {
  let s = input.toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'w')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k');
  const first = s[0];
  const rest = s.slice(1).replace(/[aeiouyhw]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

export interface ConditionTerm {
  canonical: string;
  canonicalHi: string;
  patterns: RegExp[];
  soundsLike: string[];
}

export const CONDITION_TERMS: ConditionTerm[] = [
  { canonical: 'Paralysis', canonicalHi: 'लकवा (पैरालिसिस)', patterns: [/paraly[sz]/i, /\blakwa\b/i, /लकवा|पैरालिसिस|पक्षाघात/], soundsLike: ['paralysis', 'paralyses', 'paralytic'] },
  { canonical: 'Stroke', canonicalHi: 'स्ट्रोक', patterns: [/\bstroke\b/i, /स्ट्रोक/], soundsLike: ['stroke'] },
  { canonical: 'Heart attack', canonicalHi: 'हार्ट अटैक', patterns: [/heart\s*attack/i, /dil\s*ka\s*daura/i, /हार्ट\s*अटैक|दिल का दौरा/], soundsLike: [] },
  { canonical: 'High BP', canonicalHi: 'हाई बीपी', patterns: [/\bb\.?\s?p\.?\b/i, /blood\s*pressure/i, /hypertension/i, /बीपी|ब्लड प्रेशर/], soundsLike: ['hypertension'] },
  { canonical: 'Diabetes', canonicalHi: 'शुगर (डायबिटीज़)', patterns: [/diabet/i, /\bsugar\b/i, /शुगर|डायबिटीज|मधुमेह/], soundsLike: ['diabetes', 'diabetic'] },
  { canonical: 'Heart disease', canonicalHi: 'दिल की बीमारी', patterns: [/heart\s*(disease|problem|patient)/i, /cardiac/i, /दिल की बीमारी/], soundsLike: ['cardiac'] },
  { canonical: 'Arthritis / joint pain', canonicalHi: 'जोड़ों का दर्द', patterns: [/arthritis/i, /joint\s*pain/i, /knee\s*pain/i, /जोड़ों|घुटने/], soundsLike: ['arthritis'] },
  { canonical: 'Back pain', canonicalHi: 'कमर दर्द', patterns: [/back\s*pain/i, /backache/i, /kamar\s*dard/i, /peeth\s*dard/i, /कमर\s*दर्द|पीठ\s*दर्द/], soundsLike: [] },
  { canonical: 'Asthma', canonicalHi: 'अस्थमा', patterns: [/asthma/i, /अस्थमा|दमा/], soundsLike: ['asthma'] },
  { canonical: 'Thyroid', canonicalHi: 'थायरॉइड', patterns: [/thyroid/i, /थायरॉइड/], soundsLike: ['thyroid'] },
  { canonical: "Parkinson's", canonicalHi: 'पार्किंसन', patterns: [/parkinson/i, /पार्किंसन/], soundsLike: ['parkinson', 'parkinsons'] },
  { canonical: 'Memory loss / dementia', canonicalHi: 'याददाश्त की कमी', patterns: [/dementia/i, /alzheimer/i, /memory\s*loss/i, /भूलने/], soundsLike: ['dementia', 'alzheimer'] },
  { canonical: 'Kidney disease', canonicalHi: 'किडनी की बीमारी', patterns: [/kidney/i, /किडनी/], soundsLike: ['kidney'] },
  { canonical: 'Cholesterol', canonicalHi: 'कोलेस्ट्रॉल', patterns: [/cholesterol/i, /कोलेस्ट्रॉल/], soundsLike: ['cholesterol'] },
  { canonical: 'Tremors', canonicalHi: 'हाथ कांपना', patterns: [/tremor/i, /shaking\s*hands?/i, /कांप/], soundsLike: ['tremor', 'tremors'] },
  { canonical: 'Tooth pain', canonicalHi: 'दांत दर्द', patterns: [/tooth\s*(pain|ache)/i, /toothache/i, /dant\s*dard/i, /दांत/], soundsLike: ['toothache'] },
  { canonical: 'Fever / Infection', canonicalHi: 'बुखार / इन्फेक्शन', patterns: [/\bfever\b/i, /\bbukhar\b/i, /infection/i, /बुखार|ताप/], soundsLike: ['fever', 'infection'] },
  { canonical: 'Body / Muscle pain', canonicalHi: 'बदन और मांसपेशियों का दर्द', patterns: [/muscle\s*pain/i, /body\s*pain/i, /badan\s*dard/i, /\bpain\b/i, /\bdard\b/i, /दर्द|वेदना/], soundsLike: ['muscle'] },
  { canonical: 'Acidity / Gas', canonicalHi: 'एसिडिटी और गैस', patterns: [/acidity/i, /\bgas\b/i, /stomach\s*burn/i, /pet\s*mein/i, /एसिडिटी|गैस|पेट/], soundsLike: ['acidity', 'gastritis'] },
  { canonical: 'Weakness / Fatigue', canonicalHi: 'कमज़ोरी और चक्कर', patterns: [/weakness/i, /kamzori/i, /fatigue/i, /कमज़ोरी|कमजोरी|थकान/], soundsLike: ['weakness'] },
  { canonical: 'Cold / Cough / Allergy', canonicalHi: 'सर्दी-खांसी और एलर्जी', patterns: [/\bcough\b/i, /\bcold\b/i, /allergy/i, /khansi/i, /sardi/i, /खांसी|सर्दी|एलर्जी/], soundsLike: ['allergy'] },
  { canonical: 'Migraine / Headache', canonicalHi: 'सिरदर्द / माइग्रेन', patterns: [/migraine/i, /headache/i, /sir\s*dard/i, /सिरदर्द|माइग्रेन/], soundsLike: ['migraine', 'headache'] },
];

/** Words that must never be "corrected" into a disease. */
const NEVER_CORRECT = new Set(['please', 'place', 'police', 'plus', 'policy', 'pills', 'pill', 'polish', 'palace', 'parlour', 'paris']);

/**
 * Finds all conditions mentioned, strips negated clauses ("heart stroke nahi hai, kamar dard hai"),
 * rescues phonetically misheard terms, and keeps side information (e.g. "left side paralysis").
 */
export function extractConditions(rawText: string): { en: string[]; hi: string[] } {
  // Remove clauses that are explicitly negated ("X nahi hai, Y hai" / "not X, he has Y")
  const clauses = rawText.split(/[,.;]|\b(?:but|par|lekin|aur|and)\b/i);
  const affirmativeClauses = clauses.filter(
    (c) => !/\b(nahi|nahin|not|no|dont|doesn't|बिना|नहीं)\b/i.test(c)
  );
  // If every clause was negated (e.g. "no diabetes", "BP nahi hai"), return empty instead of inverting!
  if (affirmativeClauses.length === 0) {
    return { en: [], hi: [] };
  }
  const text = affirmativeClauses.join(' ').trim();
  const lower = text.toLowerCase();
  const found: ConditionTerm[] = [];

  for (const term of CONDITION_TERMS) {
    if (term.patterns.some((p) => p.test(text))) found.push(term);
  }

  // Phonetic rescue on unigrams and bigrams (e.g. "palace is" → paralysis)
  const words = lower.replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const grams: string[] = [];
  for (let i = 0; i < words.length; i++) {
    grams.push(words[i]);
    if (i < words.length - 1) grams.push(words[i] + words[i + 1]);
  }
  for (const term of CONDITION_TERMS) {
    if (found.includes(term) || !term.soundsLike.length) continue;
    for (const g of grams) {
      if (g.length < 5 || NEVER_CORRECT.has(g)) continue;
      for (const target of term.soundsLike) {
        const keySim = levenshteinSimilarity(phoneticKey(g), phoneticKey(target));
        const rawSim = levenshteinSimilarity(g, target);
        if (g[0] === target[0] && keySim >= 0.78 && rawSim >= 0.65) {
          found.push(term);
          break;
        }
      }
      if (found.includes(term)) break;
    }
  }

  const side = /\bleft\b|baya|बाएं|बायां/i.test(text) ? 'left' : /\bright\b|daya|दाएं|दायां/i.test(text) ? 'right' : null;
  const en = found.map((t) => (t.canonical === 'Paralysis' && side ? `${side === 'left' ? 'Left' : 'Right'}-side paralysis` : t.canonical));
  const hi = found.map((t) =>
    t.canonical === 'Paralysis' && side ? `${side === 'left' ? 'बाईं' : 'दाईं'} तरफ़ लकवा` : t.canonicalHi
  );
  return { en, hi };
}

/**
 * Scores a recognition alternative by how many expected words it contains.
 * Used to pick the best of N alternatives returned by the browser recognizer.
 */
export function scoreAgainstVocabulary(alternative: string, vocabulary: string[]): number {
  if (!vocabulary.length) return 0;
  const lower = alternative.toLowerCase();
  const words = lower.split(/\s+/);
  let score = 0;
  for (const v of vocabulary) {
    if (lower.includes(v)) {
      score += 2;
      continue;
    }
    if (v.length >= 6 && words.some((w) => w.length >= 4 && levenshteinSimilarity(phoneticKey(w), phoneticKey(v)) >= 0.8)) {
      score += 1;
    }
  }
  return score;
}

export const VOCAB_CONDITIONS = [
  'paralysis', 'stroke', 'heart', 'attack', 'blood pressure', 'bp', 'diabetes', 'sugar', 'arthritis',
  'asthma', 'thyroid', 'parkinson', 'dementia', 'kidney', 'cholesterol', 'tremor', 'left side', 'right side',
];

export const VOCAB_CONTACT = [
  'at the rate', 'gmail', 'dot com', 'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'double',
];

export const VOCAB_IDENTITY = [
  'grandfather', 'grandmother', 'grandpa', 'grandma', 'father', 'mother', 'my name is', 'i am', 'dada', 'dadi', 'nana', 'nani',
];

export const VOCAB_COMPANION_CORE = [
  'check', 'scan', 'retry', 'which', 'konsi', 'kaunsi', 'goli', 'tablet', 'pill', 'strip',
  'taken', 'le liya', 'ghetli', 'yes', 'haan', 'no', 'nahi', 'chakkar', 'dizzy', 'pain',
  'snooze', 'later', 'repeat', 'bolo', 'sunai',
];

export function companionVocabulary(meds: Array<{ name: string; elderNickname?: string; aliases: string[] }>): string[] {
  const extra = meds.flatMap((m) => [m.name, m.elderNickname || '', ...m.aliases]);
  return [...VOCAB_COMPANION_CORE, ...extra].filter(Boolean);
}
