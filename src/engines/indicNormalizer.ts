/**
 * Wispr-Style Multilingual Post-ASR & Pre-TTS Text Layer for India
 * Handles English, Hindi, Hinglish (code-mixed), and Marathi (Devanagari + Roman).
 */

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

const INDIC_NUMBER_WORDS: Array<[RegExp, string]> = [
  [/शून्य|झिरो|सिफर/g, '0'],
  [/एक/g, '1'],
  [/दो|दोन/g, '2'],
  [/तीन/g, '3'],
  [/चार/g, '4'],
  [/पांच|पाँच|पाच/g, '5'],
  [/छह|छः|सहा/g, '6'],
  [/सात/g, '7'],
  [/आठ/g, '8'],
  [/नौ|नऊ/g, '9'],
  [/दस|दहा/g, '10'],
  [/पंद्रह|पंधरा/g, '15'],
  [/तीस/g, '30'],
  [/डबल/g, 'double'],
  [/ट्रिपल/g, 'triple'],
  [/एट\s*द\s*रेट|अॅट\s*द\s*रेट/g, ' at the rate '],
  [/डॉट/g, ' dot '],
  [/जीमेल|जी\s*मेल/g, ' gmail '],
  [/कॉम/g, ' com '],
  [/हफ्ता|हफ्ते|आठवडा|आठवडे/g, ' week '],
  [/महीना|महीने|महिना|महिने/g, ' month '],
  [/दिन|दिवस/g, ' days '],
  [/सुबह|सकाळी|सकाळ/g, ' morning '],
  [/दोपहर|दुपार|दुपारी/g, ' afternoon '],
  [/रात|रात्री|रात्र/g, ' night '],
  [/बजे|वाजता/g, ' pm '],
];

// Deterministic Devanagari -> Simplified Roman phonetic transliterator
// Turns "चक्कर" -> "chakkar", "गोळी" -> "goli", "एम्लोडिपिन" -> "emlodipin", "आयुष" -> "ayush"
const DEV_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'ऑ': 'o', 'अॅ': 'a',
};
const DEV_MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'a', 'ॉ': 'o',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '',
};
const DEV_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f',
};

export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d);
}

export function devanagariToRomanPhonetic(text: string): string {
  if (!hasDevanagari(text)) return text;
  const chars = Array.from(normalizeDevanagariDigits(text));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1] || '';
    if (DEV_VOWELS[ch]) {
      out += DEV_VOWELS[ch];
    } else if (DEV_CONSONANTS[ch]) {
      out += DEV_CONSONANTS[ch];
      if (next === '्') {
        i++; // virama suppresses inherent 'a'
      } else if (DEV_MATRAS[next] !== undefined && next !== 'ं' && next !== 'ँ' && next !== 'ः') {
        out += DEV_MATRAS[next];
        i++;
      } else if (next && (DEV_CONSONANTS[next] || DEV_VOWELS[next] || next === 'ं' || next === 'ँ')) {
        out += 'a';
      }
    } else if (DEV_MATRAS[ch] !== undefined) {
      out += DEV_MATRAS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Produces a unified ASCII/Roman + digit-normalized version of any English/Hindi/Hinglish/Marathi utterance
 * so downstream parsers (contact, schedule, symptoms, drug names) work identically across scripts.
 */
export function normalizeIndicForParsing(raw: string): string {
  let out = normalizeDevanagariDigits(raw);
  for (const [re, rep] of INDIC_NUMBER_WORDS) {
    out = out.replace(re, rep);
  }
  if (hasDevanagari(out)) {
    const roman = devanagariToRomanPhonetic(out);
    return `${out} ${roman}`.replace(/\s+/g, ' ').trim();
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Pre-TTS Speech Formatter:
 * Cleans symbols, abbreviations, and units so Neural Indian TTS (Neerja, Swara, Aarohi)
 * and browser voices pronounce every prompt warmly and naturally.
 */
export function formatTextForNaturalSpeech(text: string, lang: 'en-IN' | 'hi-IN' | 'mr-IN'): string {
  let s = text
    .replace(/[“”"]/g, '')
    .replace(/[~≈]\s*(\d+)\s*cm\b/gi, (_, n) =>
      lang === 'hi-IN'
        ? `लगभग ${n} सेंटीमीटर`
        : lang === 'mr-IN'
        ? `सुमारे ${n} सेंटीमीटर`
        : `about ${n} centimeters`
    )
    .replace(/(\d+)\s*mg\b/gi, (_, n) =>
      lang === 'hi-IN'
        ? `${n} मिलीग्राम`
        : lang === 'mr-IN'
        ? `${n} मिलीग्राम`
        : `${n} milligram`
    )
    .replace(/(\d+)\s*mcg\b/gi, (_, n) =>
      lang === 'en-IN' ? `${n} microgram` : `${n} माइक्रोग्राम`
    )
    .replace(/\bBP\b/g, lang === 'en-IN' ? 'B P' : 'बी पी')
    .replace(/\s*—\s*/g, ', ')
    .replace(/[()]/g, ', ')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (lang === 'hi-IN') {
    s = s.replace(/\bGrandfather\b/gi, 'दादाजी').replace(/\bGrandmother\b/gi, 'दादीजी');
  } else if (lang === 'mr-IN') {
    s = s.replace(/\bGrandfather\b/gi, 'आजोबा').replace(/\bGrandmother\b/gi, 'आजी');
  }
  return s;
}
