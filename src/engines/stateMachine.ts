import { PrescriptionItem } from '../data/prescriptions';
import { DetectedStripResult } from './visionScanner';
import { SupportedLanguage } from './voiceEngine';

export type ClinicalWorkflowState =
  | 'IDLE'
  | 'WAKE_ALERT'
  | 'SCANNING_TABLE'
  | 'CONFIRM_YES_NO'
  | 'FAMILY_ALERT_SENT';

export const WORKFLOW_STATES_ORDER: Array<{
  state: ClinicalWorkflowState;
  stepNumber: number;
  shortLabel: string;
  hindiSub: string;
}> = [
  { state: 'IDLE', stepNumber: 1, shortLabel: 'IDLE', hindiSub: 'प्रतीक्षा' },
  { state: 'WAKE_ALERT', stepNumber: 2, shortLabel: 'WAKE_ALERT', hindiSub: 'दवा का समय' },
  { state: 'SCANNING_TABLE', stepNumber: 3, shortLabel: 'SCANNING_TABLE', hindiSub: 'कैमरा स्कैन' },
  { state: 'CONFIRM_YES_NO', stepNumber: 4, shortLabel: 'CONFIRM_YES_NO', hindiSub: 'हाँ/ना पुष्टि' },
  { state: 'FAMILY_ALERT_SENT', stepNumber: 5, shortLabel: 'FAMILY_ALERT_SENT', hindiSub: 'परिवार अलर्ट' },
];

export const ZERO_GUESS_CONFIDENCE_THRESHOLD = 0.70;

export interface WhatsAppAlertMessage {
  id: string;
  timestamp: string;
  isoTimestamp?: string;
  severity: 'SUCCESS' | 'WARNING' | 'EMERGENCY';
  title: string;
  patientQuote?: string;
  medicationName?: string;
  confidenceBadge?: string;
  body: string;
  whatsappDeepLink?: string;
  emailFallbackLink?: string;
}

export interface VoiceTranscriptEntry {
  id: string;
  timestamp: string;
  speaker: 'PATIENT' | 'DRISHTI_AI' | 'SAFETY_GUARD';
  text: string;
  confidence?: number;
  intentTag?: string;
  isLowConfidenceBlocked?: boolean;
}

export function passesZeroGuessSafety(confidence: number): boolean {
  return confidence >= ZERO_GUESS_CONFIDENCE_THRESHOLD;
}

/**
 * Builds real WhatsApp Web (`https://wa.me/`) and Email (`mailto:`) escalation links
 * so caregivers can receive real external notifications if WhatsApp is unread.
 */
export function buildExternalCaregiverLinks(
  caregiverPhone: string,
  caregiverEmail: string,
  headline: string,
  details: string
): { whatsappDeepLink: string; emailFallbackLink: string } {
  const cleanPhone = caregiverPhone.replace(/[^\d]/g, '') || '919876543210';
  const fullText = `*DrishtiDawa Elder Alert*\n${headline}\n${details}`;
  const whatsappDeepLink = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(fullText)}`;
  const emailFallbackLink = `mailto:${encodeURIComponent(
    caregiverEmail || 'caregiver@family.in'
  )}?subject=${encodeURIComponent(`[DrishtiDawa Alert] ${headline}`)}&body=${encodeURIComponent(
    fullText
  )}`;

  return { whatsappDeepLink, emailFallbackLink };
}

/**
 * Generates localized spoken & banner guidance matching the exact Round 2 clinical flow:
 * - Step 1: Proactive Wake-Up ("Namaste Baba, it is 2 PM...")
 * - Step 2: Strip Identification ("Pick up the blue strip on the left side. Take one tablet of Amlodipine 5 mg with water.")
 * - Step 3: Combined Dose + Side-Effect ("I have marked your afternoon tablet as taken and sent an urgent message to your son about your dizziness. Please sit back and rest.")
 */
export function buildLocalizedGuidance(
  lang: SupportedLanguage,
  scenario:
    | 'WAKE_2PM'
    | 'ANOTHER_ROOM_ESCALATION'
    | 'SCAN_FOUND'
    | 'LOW_CONFIDENCE_LOCK'
    | 'SAFETY_YES_NO_LOCK'
    | 'DOSE_CONFIRMED'
    | 'TAKEN_WITH_SYMPTOM'
    | 'WRONG_PILL_ABORT'
    | 'SYMPTOM_EMERGENCY',
  med?: PrescriptionItem | null,
  strip?: DetectedStripResult | null,
  symptom?: string | null
): { speech: string; bannerTitle: string; bannerSub: string } {
  const medName = med ? `${med.name} ${med.dosage}` : 'Amlodipine 5 mg';
  const zoneWord = (strip?.spatialZone || 'LEFT').toLowerCase();

  switch (scenario) {
    case 'WAKE_2PM': {
      if (lang === 'mr-IN') {
        return {
          speech: `Namaste Baba, duparche 2 vajle ahet. Tumche jevan jhale ahe, aata BP chi goli (${medName}) ghyaychi vel jhali ahe. Table varil konti patti ghyaychi te mala vichara.`,
          bannerTitle: 'TIME FOR MEDICINE — 2:00 PM',
          bannerSub: `Afternoon BP Dose • ${medName} (${med?.stripLabel || 'Blue Strip'}) • Mic Auto-Listening`,
        };
      }
      if (lang === 'hi-IN') {
        return {
          speech: `नमस्ते बाबा, दोपहर के 2 बज गए हैं। आपका खाना हो गया है, अब बीपी की गोली (${medName}) लेने का समय है। मुझसे पूछिए कि टेबल पर रखी कौन सी पट्टी लेनी है।`,
          bannerTitle: 'TIME FOR MEDICINE — दोपहर 2:00 PM',
          bannerSub: `दोपहर की बीपी दवा • ${medName} • माइक अपने आप चालू है`,
        };
      }
      return {
        speech: `Namaste Baba, it is 2 PM. Your lunch is done, so it is time for your blood pressure tablet. Just ask me which strip on the table you should take.`,
        bannerTitle: 'TIME FOR MEDICINE — 2:00 PM',
        bannerSub: `Proactive Wake-Up • ${medName} (Blue Strip) • Microphone Switched to Active Listening`,
      };
    }

    case 'ANOTHER_ROOM_ESCALATION': {
      return {
        speech: `Attention Baba! Loud Distant-Room Chime Active. Your 2 PM blood pressure tablet (${medName}) is still pending. When you come near the table, just ask: "Table par konsi goli leni hai?"`,
        bannerTitle: 'LOUD CHIME ESCALATION — PATIENT IN ANOTHER ROOM',
        bannerSub: 'High-Decibel Multi-Tone Beacon Active • Waiting for voice response or escalating to Son on WhatsApp + Email',
      };
    }

    case 'SCAN_FOUND': {
      if (lang === 'mr-IN') {
        return {
          speech: strip?.positionHintMrEn || `Davya bajula asleli Blue Strip uchlun ghyavi. ${medName} chi ek goli panyasobat ghya.`,
          bannerTitle: `PICK UP ${med?.stripLabel.toUpperCase() || 'BLUE STRIP'} ON ${strip?.spatialZone || 'LEFT'} SIDE`,
          bannerSub: `Take 1 tablet of ${medName} with water • Say "Goli le liya" when done`,
        };
      }
      if (lang === 'hi-IN') {
        return {
          speech: strip?.positionHintHi || `बाएं तरफ रखी नीली पट्टी उठाएं। पानी के साथ ${medName} की एक गोली लें।`,
          bannerTitle: `${strip?.spatialZone || 'LEFT'} तरफ रखी ${med?.stripLabel.toUpperCase() || 'BLUE STRIP'} उठाएं`,
          bannerSub: `पानी के साथ ${medName} की 1 गोली लें`,
        };
      }
      return {
        speech: `Pick up the ${med?.stripColor || 'blue'} strip on the ${zoneWord} side. Take one tablet of ${medName} with water.`,
        bannerTitle: `PICK UP ${(med?.stripColor || 'BLUE').toUpperCase()} STRIP ON ${(strip?.spatialZone || 'LEFT')} SIDE`,
        bannerSub: `Take 1 tablet of ${medName} with water • Green Highlight Locked`,
      };
    }

    case 'LOW_CONFIDENCE_LOCK': {
      if (lang === 'mr-IN') {
        return {
          speech: `Kholit khup aawaj ahe kimva photo pushat ahe (<70% confidence). Mi andaje goli sangnar nahi. Krupaya punha sanga, tumhala duparchi BP goli tapasaychi ahe ka?`,
          bannerTitle: 'RETRY — TOO MUCH BACKGROUND NOISE (<70% CONFIDENCE)',
          bannerSub: 'Zero-Guess Safety Rule: Refusing to guess medicine name. Please speak again or say Yes / No.',
        };
      }
      if (lang === 'hi-IN') {
        return {
          speech: `कमरे में बहुत शोर है या कैमरा धुंधला है (70% से कम स्पष्टता)। हम अंदाज़े से दवा नहीं बताएंगे। कृपया दोबारा बताएं, क्या आप दोपहर की गोली जांचना चाहते हैं?`,
          bannerTitle: 'RETRY — शोर या कम स्पष्टता (<70% CONFIDENCE)',
          bannerSub: 'सुरक्षा नियम: अंदाज़ा लगाना मना है। कृपया दोबारा बोलें।',
        };
      }
      return {
        speech: `There is too much background noise in the room. Please tell me again, do you want me to check your afternoon tablet?`,
        bannerTitle: 'RETRY — BACKGROUND NOISE / LOW CLARITY (<70% CONF)',
        bannerSub: 'Zero-Guess Safety Rule Active: Never guessing a medicine name below 70% confidence.',
      };
    }

    case 'SAFETY_YES_NO_LOCK': {
      return {
        speech: `I heard that you took your blood pressure pill. Please say Yes to confirm, or say No to check the table again.`,
        bannerTitle: 'STRICT YES / NO VOICE CONFIRMATION LOCK',
        bannerSub: `Say "Yes / Haan" to confirm taking ${medName}, or "No / Nahi" to re-scan the table`,
      };
    }

    case 'TAKEN_WITH_SYMPTOM': {
      const symLabel = symptom || 'dizziness / chakkar';
      if (lang === 'mr-IN') {
        return {
          speech: `Mi tumchi duparchi goli (${medName}) ghetlyachi nond keli ahe, aani tumhala chakkar yet aslyacha takadicha sandesh tumchya mulala WhatsApp aani Email var pathavla ahe. Krupaya shant basa aani aaram kara.`,
          bannerTitle: `TAKEN + URGENT DIZZINESS ALERT SENT (${medName.toUpperCase()})`,
          bannerSub: `2:04 PM Alert: Baba took ${medName}, but reported feeling dizzy (${symLabel})`,
        };
      }
      if (lang === 'hi-IN') {
        return {
          speech: `मैंने आपकी दोपहर की गोली (${medName}) को लिया हुआ दर्ज कर दिया है और आपके बेटे को चक्कर आने के बारे में तुरंत व्हाट्सएप व ईमेल संदेश भेज दिया है। कृपया बैठ जाएं और आराम करें।`,
          bannerTitle: `दवा दर्ज + चक्कर आने का आपातकालीन अलर्ट भेजा गया`,
          bannerSub: `2:04 PM Alert: Baba took ${medName}, but reported feeling dizzy`,
        };
      }
      return {
        speech: `I have marked your afternoon tablet as taken and sent an urgent message to your son about your dizziness. Please sit back and rest.`,
        bannerTitle: `TAKEN + URGENT SYMPTOM ALERT (${symLabel.toUpperCase()})`,
        bannerSub: `2:04 PM Alert: Baba took ${medName}, but reported feeling dizzy • WhatsApp & Email Dispatched`,
      };
    }

    case 'DOSE_CONFIRMED': {
      if (lang === 'mr-IN') {
        return {
          speech: `Shabbas! ${medName} ghetlyachi nond jhali ahe. Tumchya mulala WhatsApp var sandesh pathavla ahe.`,
          bannerTitle: `DOSE COMPLETED — ${medName.toUpperCase()}`,
          bannerSub: 'Marked TAKEN in green • Caregiver notified on WhatsApp',
        };
      }
      if (lang === 'hi-IN') {
        return {
          speech: `बहुत बढ़िया! ${medName} लेने की पुष्टि हो गई है। आपके परिवार को व्हाट्सएप पर सूचना भेज दी गई है।`,
          bannerTitle: `दवा ले ली गई — ${medName.toUpperCase()}`,
          bannerSub: 'रिकॉर्ड सुरक्षित • परिवार को व्हाट्सएप संदेश भेजा गया',
        };
      }
      return {
        speech: `I have marked your ${medName} tablet as taken and notified your family on WhatsApp.`,
        bannerTitle: `DOSE CONFIRMED & LOGGED — ${medName.toUpperCase()}`,
        bannerSub: 'Status updated to TAKEN • Family WhatsApp Alert Delivered',
      };
    }

    case 'WRONG_PILL_ABORT': {
      return {
        speech: `Stop! Do not take that tablet. I am re-scanning the table and alerting your caregiver.`,
        bannerTitle: 'STOP — DO NOT TAKE THIS PILL',
        bannerSub: 'Patient said NO / Mismatch detected • Re-scanning tabletop & alerting caregiver',
      };
    }

    case 'SYMPTOM_EMERGENCY': {
      const sym = symptom || 'chakkar / dizziness';
      return {
        speech: `Urgent attention! You reported "${sym}". Please sit back and rest immediately. I have sent an urgent WhatsApp and Email alert to your son.`,
        bannerTitle: `URGENT SYMPTOM ALERT: "${sym.toUpperCase()}"`,
        bannerSub: 'Emergency WhatsApp & Email dispatched to Family Caregiver • Please sit down safely',
      };
    }
  }
}
