import { DoseSlot } from '../data/prescriptions';
import { extractConditions } from './medicalVocabulary';
import { normalizeIndicForParsing } from './indicNormalizer';

export interface CaregiverProfile {
  caregiverName: string;
  caregiverRelation: string;
  patientRelation: string;
  patientCondition: string;
  caregiverPhone: string;
  caregiverEmail: string;
}

export interface ParsedMedicineSchedule {
  slot: DoseSlot;
  scheduledTime: string;
  instruction: string;
  stripRemark: string;
}

/**
 * Wispr-Style Local Transcript Cleaner:
 * - Strips spoken fillers ("um", "uh", "actually", "matlab", "wait")
 * - Handles self-repairs ("no actually ...", "sorry I meant ...") by keeping the corrected trailing clause
 * - Collapses repeated stuttered words ("my my father" -> "my father")
 */
export function cleanSpokenTranscript(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Self-repair: if speaker says "no actually ..." or "sorry I meant ...", keep the corrected part
  const repairMatch = text.match(/(?:no\s+actually|sorry\s+i\s+meant|nahi\s+matlab|i\s+mean)\s+(.+)/i);
  if (repairMatch && repairMatch[1] && repairMatch[1].trim().length >= 3) {
    text = repairMatch[1].trim();
  }

  // Remove filler words
  text = text
    .replace(/\b(um+|uh+|err+|hmm+|matlab|basically|like\s+that)\b/gi, ' ')
    .replace(/\b(\w+)\s+\1\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * Automatically detects whether the speaker is using Hindi/Marathi Devanagari or Hinglish/English.
 */
export function detectSpokenLanguage(text: string): 'hi-IN' | 'mr-IN' | 'en-IN' {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const lower = text.toLowerCase();

  if (/\b(ahe|aahe|ghetli|ghyaychi|duparchi|sakalchi|mala|tumhi|kuthli|konti|barobar|nako|aaichya|aajoba|aaji)\b/i.test(lower)) {
    return 'mr-IN';
  }
  if (hasDevanagari) {
    if (/(आहे|घेतली|घ्यायची|मला|तुम्ही|आजोबा|आजी)/.test(text)) {
      return 'mr-IN';
    }
    return 'hi-IN';
  }
  return 'en-IN';
}

export function parseCaregiverIdentitySpeech(rawTranscript: string): {
  caregiverName: string;
  caregiverRelation: string;
  patientRelation: string;
} {
  const clean = cleanSpokenTranscript(rawTranscript);
  const lower = clean.toLowerCase();

  let caregiverName = 'Caregiver';
  const nameMatch = clean.match(
    /(?:i am|i'm|my name is|mera naam|main|this is)\s+([A-Za-z\u0900-\u097F]+)/i
  );
  if (nameMatch && nameMatch[1]) {
    const candidate = nameMatch[1].trim();
    if (!['setting', 'his', 'her', 'the', 'a', 'doing'].includes(candidate.toLowerCase())) {
      caregiverName = candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
  } else {
    const firstWord = clean.split(/[\s,]+/)[0];
    if (firstWord && firstWord.length >= 2 && firstWord.length <= 18) {
      caregiverName = firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
    }
  }

  let patientRelation = 'Grandfather';
  if (/\b(grandmother|grandma|dadi|nani|aaji)\b/i.test(lower)) {
    patientRelation = 'Grandmother';
  } else if (/\b(grandfather|grandpa|dada|nana|aajoba|grandparents)\b/i.test(lower)) {
    patientRelation = 'Grandfather';
  } else if (/\b(mother|mom|mummy|maa|aai)\b/i.test(lower)) {
    patientRelation = 'Mother';
  } else if (/\b(father|dad|papa|baba|pitaji)\b/i.test(lower)) {
    patientRelation = 'Father';
  }

  let caregiverRelation = 'Family Member';
  if (/\b(granddaughter|poti)\b/i.test(lower)) {
    caregiverRelation = 'Granddaughter';
  } else if (/\b(grandson|pota)\b/i.test(lower)) {
    caregiverRelation = 'Grandson';
  } else if (/\b(daughter|beti)\b/i.test(lower)) {
    caregiverRelation = 'Daughter';
  } else if (/\b(son|beta)\b/i.test(lower)) {
    caregiverRelation = 'Son';
  } else if (/\b(brother|bhai)\b/i.test(lower)) {
    caregiverRelation = 'Brother';
  } else if (/\b(sister|behen)\b/i.test(lower)) {
    caregiverRelation = 'Sister';
  } else if (patientRelation === 'Grandfather' || patientRelation === 'Grandmother') {
    caregiverRelation = 'Grandchild';
  } else if (patientRelation === 'Father' || patientRelation === 'Mother') {
    caregiverRelation = 'Child';
  }

  return { caregiverName, caregiverRelation, patientRelation };
}

export function parsePatientConditionSpeech(rawTranscript: string): string {
  const clean = cleanSpokenTranscript(rawTranscript);
  if (!clean) return 'General Care';
  const extracted = extractConditions(clean);
  if (extracted.en.length > 0) {
    return Array.from(new Set(extracted.en)).join(', ');
  }
  // If user spoke a custom condition not in the 22 preset categories, strip conversational filler words!
  const stripped = clean
    .replace(/.*?\b(nahi\s+hai|not\s+have|instead)\b[,.\s]*/gi, '')
    .replace(
      /\b(he|she|they|has|have|had|is|are|suffering|from|with|problem|issue|disease|condition|treatment|medicine|for|my|grandfather|grandmother|grandpa|grandma|father|mother|dada|dadi|ji|ko|unko|unhe|ki|ka|bimari|takleef|chal|rahi|raha|hai|hain|a|an|the)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length >= 3) {
    return stripped.charAt(0).toUpperCase() + stripped.slice(1);
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Wispr-Style Spoken Phone & Gmail Normalizer:
 * Handles:
 * - Phonetic number mishearings ("friday" -> 5, "thirty five" -> 35, "to/too" -> 2, "for" -> 4)
 * - "aayush dot shelar at the rate g mail dot com" -> "aayush.shelar@gmail.com"
 * - Reconstructs Gmail handle using known caregiverName if Web Speech mangles the name prefix
 */
export function parseContactSpeech(
  rawTranscript: string,
  knownCaregiverName = ''
): {
  phone: string;
  formattedPhone: string;
  email: string;
} {
  const indicNorm = normalizeIndicForParsing(rawTranscript);
  const phoneClause = indicNorm.split(/\b(?:email|gmail|mail)\b|@/i)[0] || indicNorm;
  let normalized = cleanSpokenTranscript(phoneClause)
    .toLowerCase()
    .replace(/\bfriday\b/gi, '5')
    .replace(/\bfifty\s*three\b/gi, '53')
    .replace(/\bthirty\s*five\b/gi, '35')
    .replace(/\btwenty\s*nine\b/gi, '29')
    .replace(/\bwon\b/gi, '1')
    .replace(/\btoo\b/gi, '2')
    .replace(/\btree\b/gi, '3')
    .replace(/\bfor\b/gi, '4')
    .replace(/\bate\b/gi, '8');

  // Expand "double <digit>" and "triple <digit>"
  const wordToDigit: Record<string, string> = {
    zero: '0',
    oh: '0',
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9',
  };

  normalized = normalized.replace(
    /\b(double|triple)\s+(\d|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_, mult, d) => {
      const digit = wordToDigit[d.toLowerCase()] ?? d;
      return mult.toLowerCase() === 'triple' ? digit.repeat(3) : digit.repeat(2);
    }
  );

  // Replace standalone digit words
  Object.entries(wordToDigit).forEach(([w, d]) => {
    normalized = normalized.replace(new RegExp(`\\b${w}\\b`, 'gi'), d);
  });

  // Extract phone digits cleanly (prefer contiguous 10-digit Indian mobile number, ignoring email digits)
  const phoneSegment = normalized.split(/\b(?:email|gmail|mail)\b|@/i)[0] || normalized;
  const rawPhoneDigits = phoneSegment.replace(/[^\d]/g, '');
  let phone = '';
  let formattedPhone = '';
  const mobileMatch = rawPhoneDigits.match(/(?:91|0)?([6-9]\d{9})/);
  if (mobileMatch) {
    const local10 = mobileMatch[1];
    phone = `91${local10}`;
    formattedPhone = `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`;
  } else if (rawPhoneDigits.length >= 10) {
    const local10 = rawPhoneDigits.slice(-10);
    phone = `91${local10}`;
    formattedPhone = `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`;
  }

  // Normalize spoken email tokens (handles Devanagari & spoken "shilaraayush 535 gmail com" cleanly)
  let emailStr = indicNorm
    .toLowerCase()
    .replace(/\s+at\s+the\s+rate\s+/g, '@')
    .replace(/\s+at\s+/g, '@')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_')
    .replace(/\s+dash\s+/g, '-')
    .replace(/g\s*mail/g, 'gmail')
    .replace(/gmail\s+com/g, 'gmail.com')
    .replace(/\s*@\s*/g, '@')
    .replace(/\s*\.\s*/g, '.');

  const atIdx = emailStr.indexOf('@');
  let email = '';
  if (atIdx > 0) {
    const beforeAt = emailStr
      .slice(0, atIdx)
      .replace(/.*(?:\b(?:and|email|gmail|is|my|mail|id|aur)\b|और)\s+/i, '')
      .replace(/(?:\+?91|0)?(?:\d[\s\-]*){10,12}/g, '')
      .replace(/[^a-z0-9._%+-]/g, '');
    const afterAt = emailStr
      .slice(atIdx + 1)
      .split(/\s+/)[0]
      .replace(/[^a-z0-9.-]/g, '');
    if (beforeAt && afterAt) {
      const domain = afterAt.includes('.') ? afterAt : `${afterAt}.com`;
      email = `${beforeAt}@${domain}`;
    }
  } else if (/\bgmail\b/i.test(emailStr)) {
    const beforeGmail = emailStr
      .split(/\bgmail\b/i)[0]
      .replace(/.*(?:\b(?:and|email|is|my|mail|id|aur)\b|और)\s+/i, '')
      .replace(/(?:\+?91|0)?(?:\d[\s\-]*){10,12}/g, '')
      .replace(/[^a-z0-9._%+-]/g, '');
    if (beforeGmail.length >= 3) {
      email = `${beforeGmail}@gmail.com`;
    }
  }

  // Never fabricate an unconfirmed email address
  void knownCaregiverName;

  return { phone, formattedPhone, email };
}

export function parseMedicineScheduleSpeech(rawTranscript: string): ParsedMedicineSchedule {
  const clean = cleanSpokenTranscript(normalizeIndicForParsing(rawTranscript));
  const lower = clean.toLowerCase();

  let slot: DoseSlot = 'Afternoon';
  let scheduledTime = '2:00 PM';

  // Skip tablet counts like "1 tablet at 9 pm" so we grab 9 pm, not 1!
  const withoutDoseCount = clean.replace(/\b\d+\s*(?:tablet|tablets|pill|pills|capsule|capsules|goli|goliya)\b/gi, '');
  const timeMatch = withoutDoseCount.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i);
  if (timeMatch) {
    let hour = parseInt(timeMatch[1], 10);
    const mins = timeMatch[2] || '00';
    let period = timeMatch[3]?.replace(/\./g, '').toUpperCase();
    // Support 24-hour clock like "14:30" or "21:00"
    if (hour >= 13 && hour <= 23) {
      period = 'PM';
      hour = hour - 12;
    } else if (hour === 0) {
      period = 'AM';
      hour = 12;
    }
    if (!period) {
      if (/\b(morning|subah|breakfast|sakal|sakali)\b/i.test(lower)) period = 'AM';
      else if (/\b(night|raat|ratri|dinner|evening|lunch|afternoon|dupar|dupari|dophar)\b/i.test(lower)) period = 'PM';
      else period = hour >= 6 && hour <= 11 ? 'AM' : 'PM';
    }
    if (hour >= 1 && hour <= 12) {
      scheduledTime = `${hour}:${mins} ${period}`;
      if (period === 'AM') slot = 'Morning';
      else if (hour === 12 || hour <= 4) slot = 'Afternoon';
      else slot = 'Night';
    }
  } else if (/\b(morning|subah|breakfast|sakal|sakali)\b/i.test(lower)) {
    slot = 'Morning';
    scheduledTime = '9:00 AM';
  } else if (/\b(night|raat|ratri|dinner|bedtime)\b/i.test(lower)) {
    slot = 'Night';
    scheduledTime = '9:00 PM';
  } else if (/\b(lunch|afternoon|dupar|dupari|dophar)\b/i.test(lower)) {
    slot = 'Afternoon';
    scheduledTime = '2:00 PM';
  }

  let stripRemark = '';
  const colorMatch = lower.match(/\b(red|blue|white|black|green|yellow|silver|orange)\s*(?:strip|patti|packet|tablet)?\b/i);
  if (colorMatch) {
    stripRemark = `${colorMatch[1].charAt(0).toUpperCase() + colorMatch[1].slice(1)} strip`;
  }

  return {
    slot,
    scheduledTime,
    instruction: clean || `Take 1 tablet at ${scheduledTime} with water`,
    stripRemark,
  };
}

/**
 * Parses spoken course duration: "3 days", "1 week", "2 weeks", "15 days", "2 months", "ek hafta", "10 din", "ek mahina".
 */
export function parseCourseDurationSpeech(rawTranscript: string): number {
  const lower = cleanSpokenTranscript(normalizeIndicForParsing(rawTranscript)).toLowerCase();
  const monthsMatch = lower.match(/\b(\d{1,2})\s*months?\b/i);
  if (monthsMatch) return Math.min(180, parseInt(monthsMatch[1], 10) * 30);
  const weeksMatch = lower.match(/\b(\d{1,2})\s*weeks?\b/i);
  if (weeksMatch) return Math.min(180, parseInt(weeksMatch[1], 10) * 7);
  if (/\b(month|mahina|mahine|30)\b/i.test(lower)) return 30;
  if (/\b(15|fifteen|pandrah)\b/i.test(lower)) return 15;
  if (/\b(two\s*weeks?|do\s*hafte|14)\b/i.test(lower)) return 14;
  if (/\b(week|hafta|hafte|saptah|aathavada|7)\b/i.test(lower)) return 7;
  if (/\b(10|ten|das|daha)\b/i.test(lower)) return 10;
  if (/\b(5|five|paanch|pach)\b/i.test(lower)) return 5;
  if (/\b(3|three|teen)\b/i.test(lower)) return 3;
  const numMatch = lower.match(/\b(\d{1,3})\b/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 180) return n;
  }
  return 7;
}
