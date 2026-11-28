import { DoseSlot } from '../data/prescriptions';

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
 * Automatically detects whether the speaker is using Hindi/Marathi Devanagari or Hinglish/English
 * without needing any manual language buttons in the UI.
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

/**
 * Parses Q1: "I am Aayush, setting this up for my grandfather" / "My name is Priya, granddaughter, for my grandmother"
 */
export function parseCaregiverIdentitySpeech(transcript: string): {
  caregiverName: string;
  caregiverRelation: string;
  patientRelation: string;
} {
  const clean = transcript.trim();
  const lower = clean.toLowerCase();

  // Extract name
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

  // Extract patient relation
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

  // Extract caregiver relation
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

/**
 * Parses Q2: "He had a heart stroke and paralysis, high BP"
 */
export function parsePatientConditionSpeech(transcript: string): string {
  const clean = transcript.trim();
  if (!clean) return 'Chronic Medication Care';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Parses Q3: Spoken phone number & Gmail
 * Handles: "919876543210 and aayush at the rate gmail dot com"
 */
export function parseContactSpeech(transcript: string): {
  phone: string;
  email: string;
} {
  let normalized = transcript
    .toLowerCase()
    .replace(/\s+at\s+the\s+rate\s+/g, '@')
    .replace(/\s+at\s+/g, '@')
    .replace(/\s+dot\s+/g, '.')
    .replace(/gmail\s+com/g, 'gmail.com')
    .replace(/zero/g, '0')
    .replace(/one/g, '1')
    .replace(/two/g, '2')
    .replace(/three/g, '3')
    .replace(/four/g, '4')
    .replace(/five/g, '5')
    .replace(/six/g, '6')
    .replace(/seven/g, '7')
    .replace(/eight/g, '8')
    .replace(/nine/g, '9');

  // Extract phone digits
  const digitsOnly = normalized.replace(/[^\d]/g, '');
  let phone = '';
  if (digitsOnly.length >= 10) {
    phone = digitsOnly.length === 10 ? `91${digitsOnly}` : digitsOnly.slice(0, 12);
  }

  // Extract email
  const compactEmailAttempt = normalized.replace(/\s*@\s*/g, '@').replace(/\s*\.\s*/g, '.');
  const emailMatch = compactEmailAttempt.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  const email = emailMatch ? emailMatch[0] : '';

  return { phone, email };
}

/**
 * Parses Phase 2 Step 2: Time & custom spoken instruction for a scanned medicine.
 * Example: "After lunch at 1:30 PM, tell him to take 1 tablet from the red strip"
 */
export function parseMedicineScheduleSpeech(transcript: string): ParsedMedicineSchedule {
  const clean = transcript.trim();
  const lower = clean.toLowerCase();

  let slot: DoseSlot = 'Afternoon';
  let scheduledTime = '2:00 PM';

  // Detect explicit time like "1:30", "2 pm", "9 am", "8:30 pm"
  const timeMatch = clean.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i);
  if (timeMatch) {
    const hour = parseInt(timeMatch[1], 10);
    const mins = timeMatch[2] || '00';
    let period = timeMatch[3]?.replace(/\./g, '').toUpperCase();
    if (!period) {
      if (/\b(morning|subah|breakfast)\b/i.test(lower)) period = 'AM';
      else if (/\b(night|raat|dinner|evening|lunch|afternoon|dupar|dophar)\b/i.test(lower)) period = 'PM';
      else period = hour >= 6 && hour <= 11 ? 'AM' : 'PM';
    }
    if (hour >= 1 && hour <= 12) {
      scheduledTime = `${hour}:${mins} ${period}`;
      if (period === 'AM') slot = 'Morning';
      else if (hour >= 12 || hour <= 4) slot = 'Afternoon';
      else slot = 'Night';
    }
  } else if (/\b(morning|subah|breakfast|sakal)\b/i.test(lower)) {
    slot = 'Morning';
    scheduledTime = '9:00 AM';
  } else if (/\b(night|raat|dinner|bedtime)\b/i.test(lower)) {
    slot = 'Night';
    scheduledTime = '9:00 PM';
  } else if (/\b(lunch|afternoon|dupar|dophar)\b/i.test(lower)) {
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
