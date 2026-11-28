export interface IndianDrugFact {
  canonicalName: string;
  genericSalt: string;
  typicalDosage: string;
  trueMedicalPurpose: string;
  safetyWarning: string;
  spokenAliases: string[];
  ocrTokens: string[];
}

/**
 * Local Zero-Key Indian Drug Knowledge Base:
 * Lets DrishtiDawa correct mispronounced drug names ("zero doll" -> "Zerodol-MR", "aclo fenac" -> "Aceclofenac 100 mg"),
 * tell the caregiver/patient the TRUE medical use of a scanned tablet, and warn against wrong-purpose or high-dose errors.
 */
export const INDIAN_DRUG_KB: IndianDrugFact[] = [
  {
    canonicalName: 'Zerodol-MR',
    genericSalt: 'Aceclofenac 100 mg + Tizanidine 2 mg',
    typicalDosage: '100 mg',
    trueMedicalPurpose: 'Muscle relaxation and joint/back pain relief (NOT for blood pressure or diabetes)',
    safetyWarning: 'Take strictly after food to prevent stomach acidity; may cause mild drowsiness.',
    spokenAliases: [
      'zerodol',
      'zerodol mr',
      'zero doll',
      'zero dol',
      'zerodol-mr',
      'aceclofenac',
      'aclofenac',
      'aclo fenac',
      'tizanidine',
      'muscle pain',
    ],
    ocrTokens: ['ZERODOL', 'ACECLOFENAC', 'TIZANIDINE', '100MG', '100 MG'],
  },
  {
    canonicalName: 'Amlodipine',
    genericSalt: 'Amlodipine Besilate 5 mg',
    typicalDosage: '5 mg',
    trueMedicalPurpose: 'High Blood Pressure (Hypertension) and heart protection',
    safetyWarning: 'Do not double dose; report dizziness or ankle swelling immediately.',
    spokenAliases: ['amlodipine', 'amlo', 'amlong', 'bp goli', 'blood pressure', 'amlokind'],
    ocrTokens: ['AMLODIPINE', 'AMLONG', 'AMLOKIND', '5MG', '5 MG'],
  },
  {
    canonicalName: 'Metformin',
    genericSalt: 'Metformin Hydrochloride 500 mg',
    typicalDosage: '500 mg',
    trueMedicalPurpose: 'Type-2 Diabetes / Blood Sugar Control',
    safetyWarning: 'Take with or right after meals to avoid stomach upset.',
    spokenAliases: ['metformin', 'met formin', 'glycomet', 'sugar goli', 'diabetes'],
    ocrTokens: ['METFORMIN', 'GLYCOMET', '500MG', '500 MG'],
  },
  {
    canonicalName: 'EcoSprin',
    genericSalt: 'Aspirin Gastro-Resistant 75 mg',
    typicalDosage: '75 mg',
    trueMedicalPurpose: 'Blood thinner to prevent heart attack and stroke clots',
    safetyWarning: 'Swallow whole with water after dinner; never crush or chew.',
    spokenAliases: ['ecosprin', 'eco sprin', 'aspirin', 'heart goli', 'blood thinner'],
    ocrTokens: ['ECOSPRIN', 'ASPIRIN', '75MG', '75 MG'],
  },
  {
    canonicalName: 'Telmisartan',
    genericSalt: 'Telmisartan 40 mg',
    typicalDosage: '40 mg',
    trueMedicalPurpose: 'Blood Pressure Control and stroke prevention',
    safetyWarning: 'Take at the same time daily; monitor for dizziness when standing up.',
    spokenAliases: ['telmisartan', 'telma', 'telma 40', 'telmi', 'telsar'],
    ocrTokens: ['TELMISARTAN', 'TELMA', '40MG', '40 MG'],
  },
  {
    canonicalName: 'Dolo-650',
    genericSalt: 'Paracetamol 650 mg',
    typicalDosage: '650 mg',
    trueMedicalPurpose: 'Fever and mild-to-moderate body ache relief',
    safetyWarning: 'Do not exceed 3 tablets in 24 hours to protect the liver.',
    spokenAliases: ['dolo', 'dolo 650', 'paracetamol', 'crocin', 'fever', 'bukhar'],
    ocrTokens: ['DOLO', 'PARACETAMOL', '650', 'CROCIN'],
  },
  {
    canonicalName: 'Pan-40',
    genericSalt: 'Pantoprazole 40 mg',
    typicalDosage: '40 mg',
    trueMedicalPurpose: 'Acidity, gas, and stomach ulcer protection',
    safetyWarning: 'Best taken 30 minutes before breakfast on an empty stomach.',
    spokenAliases: ['pan 40', 'pan40', 'pantop', 'pantoprazole', 'acidity', 'gas'],
    ocrTokens: ['PAN 40', 'PAN-40', 'PANTOP', 'PANTOPRAZOLE'],
  },
  {
    canonicalName: 'Atorvastatin',
    genericSalt: 'Atorvastatin 10 mg / 20 mg',
    typicalDosage: '10 mg',
    trueMedicalPurpose: 'Cholesterol lowering and heart/stroke protection',
    safetyWarning: 'Usually taken at night; report unexplained muscle pain.',
    spokenAliases: ['atorvastatin', 'atorva', 'lipitor', 'cholesterol', 'storvas'],
    ocrTokens: ['ATORVASTATIN', 'ATORVA', 'STORVAS'],
  },
  {
    canonicalName: 'Clopidogrel',
    genericSalt: 'Clopidogrel 75 mg',
    typicalDosage: '75 mg',
    trueMedicalPurpose: 'Anti-platelet blood thinner for post-stroke and heart care',
    safetyWarning: 'Do not skip doses without doctor advice; watch for unusual bruising.',
    spokenAliases: ['clopidogrel', 'clopilet', 'plavix', 'clopivas', 'deplatt'],
    ocrTokens: ['CLOPIDOGREL', 'CLOPILET', 'DEPLATT', 'CLOPIVAS'],
  },
];

/**
 * Looks up a medicine from either spoken text (handling mispronunciations) or OCR text.
 */
export function lookupIndianDrugTruth(
  spokenText: string,
  ocrText = ''
): IndianDrugFact | null {
  const combined = `${spokenText} ${ocrText}`.toLowerCase();
  if (!combined.trim()) return null;

  for (const drug of INDIAN_DRUG_KB) {
    if (
      drug.spokenAliases.some((a) => combined.includes(a.toLowerCase())) ||
      drug.ocrTokens.some((tok) => combined.includes(tok.toLowerCase()))
    ) {
      return drug;
    }
  }
  return null;
}
