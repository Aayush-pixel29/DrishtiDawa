import type { StripVisualFingerprint } from '../engines/visualFingerprint';

export type StripColor = 'white' | 'blue' | 'red';
export type DoseSlot = 'Morning' | 'Afternoon' | 'Night';
export type DoseStatus = 'TAKEN' | 'PENDING' | 'ALERTED';

export interface VisualSignature {
  dominantColorLabel: string;
  patternSummary: string;
  avgH: number;
  avgS: number;
  avgV: number;
  thumbnailDataUrl?: string;
  fingerprint?: StripVisualFingerprint;
}

export interface PrescriptionItem {
  id: string;
  name: string;
  dosage: string;
  stripColor: StripColor;
  stripLabel: string;
  slot: DoseSlot;
  scheduledTime: string;
  status: DoseStatus;
  purpose: string;
  doseInstruction?: string;
  elderNickname?: string;
  courseDays?: number; // e.g., 3, 7, 10, 30
  daysCompleted?: number;
  pillsRemaining?: number;
  lastTakenDayKey?: string;
  aliases: string[];
  ocrKeywords: string[];
  spokenHintHiEn: string;
  spokenHintMrEn: string;
  spokenHintHi: string;
  visualSignature?: VisualSignature;
}

export const INITIAL_PRESCRIPTIONS: PrescriptionItem[] = [
  {
    id: 'med-metformin',
    name: 'Metformin',
    dosage: '500 mg',
    stripColor: 'white',
    stripLabel: 'White Strip',
    slot: 'Morning',
    scheduledTime: '9:00 AM',
    status: 'TAKEN',
    purpose: 'Diabetes / Blood Sugar Control',
    doseInstruction: '1 tablet after breakfast with water',
    aliases: ['sugar', 'diabetes', 'safed', 'white', 'subah', 'metformin', 'glycomet'],
    ocrKeywords: ['METFORMIN', '500', 'SUGAR', 'GLYCOMET'],
    spokenHintHiEn: 'Subah ki Safed (White) Metformin 500mg sugar ki goli',
    spokenHintMrEn: 'Sakalchi Pandhri (White) Metformin 500mg sugar chi goli',
    spokenHintHi: 'सुबह की सफ़ेद मेटफॉर्मिन 500mg शुगर की गोली',
  },
  {
    id: 'med-amlodipine',
    name: 'Amlodipine',
    dosage: '5 mg',
    stripColor: 'blue',
    stripLabel: 'Blue Strip',
    slot: 'Afternoon',
    scheduledTime: '2:00 PM',
    status: 'PENDING',
    purpose: 'Blood Pressure (BP) Control',
    doseInstruction: '1 tablet after lunch with water',
    aliases: ['bp', 'blood pressure', 'neeli', 'blue', 'nili', 'neeli patti', 'bp goli', 'dupar', 'dophar', 'amlodipine', 'amlong'],
    ocrKeywords: ['AMLODIPINE', '5MG', '5 MG', 'BP', 'AMLONG'],
    spokenHintHiEn: 'Dophar ki Neeli (Blue) Amlodipine 5mg BP ki goli',
    spokenHintMrEn: 'Duparchi Nili (Blue) Amlodipine 5mg BP chi goli',
    spokenHintHi: 'दोपहर की नीली एम्लोडिपिन 5mg बीपी की गोली',
  },
  {
    id: 'med-ecosprin',
    name: 'EcoSprin',
    dosage: '75 mg',
    stripColor: 'red',
    stripLabel: 'Red Strip',
    slot: 'Night',
    scheduledTime: '9:00 PM',
    status: 'PENDING',
    purpose: 'Heart / Blood Thinner',
    doseInstruction: '1 tablet after dinner with water',
    aliases: ['heart', 'blood thinner', 'laal', 'red', 'raat', 'ecosprin', 'aspirin'],
    ocrKeywords: ['ECOSPRIN', '75', 'HEART', 'ASPIRIN'],
    spokenHintHiEn: 'Raat ki Laal (Red) EcoSprin 75mg heart ki goli',
    spokenHintMrEn: 'Ratrichi Laal (Red) EcoSprin 75mg heart chi goli',
    spokenHintHi: 'रात की लाल इकोस्प्रिन 75mg हार्ट की गोली',
  },
];
