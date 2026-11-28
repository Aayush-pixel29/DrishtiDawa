import { levenshteinSimilarity } from '../engines/phoneticMatcher';

export interface IndianDrugFact {
  canonicalName: string;
  genericSalt: string;
  typicalDosage: string;
  trueMedicalPurpose: string;
  trueMedicalPurposeHi: string;
  safetyWarning: string;
  safetyWarningHi: string;
  spokenAliases: string[];
  ocrTokens: string[];
}

/**
 * Local Zero-Key Indian Drug Knowledge Base with Levenshtein Fuzzy Mispronunciation Matching.
 * Includes the user's real test strips (Zerodol-MR & Ketorol-DT / Ketorolac Tromethamine)
 * plus common chronic Indian elder medications.
 */
export const INDIAN_DRUG_KB: IndianDrugFact[] = [
  {
    canonicalName: 'Zerodol-MR',
    genericSalt: 'Aceclofenac 100 mg + Tizanidine 2 mg',
    typicalDosage: '100 mg',
    trueMedicalPurpose: 'Muscle relaxation and joint/back pain relief (NOT for blood pressure or diabetes)',
    trueMedicalPurposeHi: 'मांसपेशियों और जोड़ों के दर्द से राहत के लिए (यह बीपी या शुगर की दवा नहीं है)',
    safetyWarning: 'Take strictly after food to prevent stomach acidity; may cause mild drowsiness.',
    safetyWarningHi: 'खाना खाने के बाद ही लें ताकि पेट में जलन न हो; इससे हल्की नींद आ सकती है।',
    spokenAliases: [
      'zerodol',
      'zerodol mr',
      'zero doll',
      'zero dol',
      'zerodol-mr',
      'zerodol sp',
      'zerodol p',
      'aceclofenac',
      'aclofenac',
      'aclo fenac',
      'tizanidine',
      'dawn bond',
      'muscle pain',
    ],
    ocrTokens: ['ZERODOL', 'ACECLOFENAC', 'TIZANIDINE', '100MG', '100 MG', 'IPCA'],
  },
  {
    canonicalName: 'Ketorol-DT',
    genericSalt: 'Ketorolac Tromethamine 10 mg Dispersible Tablet',
    typicalDosage: '10 mg',
    trueMedicalPurpose: 'Short-term severe pain relief such as dental/tooth pain or acute body pain',
    trueMedicalPurposeHi: 'तेज़ दर्द जैसे दांत के दर्द या अचानक शरीर के दर्द से तुरंत राहत के लिए',
    safetyWarning: 'Dissolve in a spoon of water before taking; do not take on an empty stomach or for more than 5 days without doctor advice.',
    safetyWarningHi: 'एक चम्मच पानी में घोलकर लें; खाली पेट न लें और डॉक्टर की सलाह के बिना 5 दिन से ज़्यादा न खाएं।',
    spokenAliases: [
      'ketorol',
      'ketorol dt',
      'ketorol-dt',
      'ketorolac',
      'ketorolac tromethamine',
      'tromethamine',
      'dispersible',
      'toot leg dt',
      'tooth pain',
      'dant dard',
      '2 lakh',
      'two lakh',
      'tarenemec',
    ],
    ocrTokens: ['KETOROL', 'KETOROLAC', 'TROMETHAMINE', 'DISPERSIBLE', '10MG', '10 MG', 'DR REDDY'],
  },
  {
    canonicalName: 'Amlodipine',
    genericSalt: 'Amlodipine Besilate 5 mg',
    typicalDosage: '5 mg',
    trueMedicalPurpose: 'High Blood Pressure (Hypertension) and heart protection',
    trueMedicalPurposeHi: 'हाई ब्लड प्रेशर (बीपी) कंट्रोल और दिल की सुरक्षा के लिए',
    safetyWarning: 'Do not double dose; report dizziness or ankle swelling immediately.',
    safetyWarningHi: 'डबल डोज़ न लें; चक्कर आने या पैरों में सूजन होने पर तुरंत परिवार को बताएं।',
    spokenAliases: ['amlodipine', 'amlo', 'amlong', 'bp goli', 'blood pressure', 'amlokind'],
    ocrTokens: ['AMLODIPINE', 'AMLONG', 'AMLOKIND', '5MG', '5 MG'],
  },
  {
    canonicalName: 'Metformin',
    genericSalt: 'Metformin Hydrochloride 500 mg',
    typicalDosage: '500 mg',
    trueMedicalPurpose: 'Type-2 Diabetes / Blood Sugar Control',
    trueMedicalPurposeHi: 'डायबिटीज़ और ब्लड शुगर कंट्रोल करने के लिए',
    safetyWarning: 'Take with or right after meals to avoid stomach upset.',
    safetyWarningHi: 'खाना खाने के साथ या तुरंत बाद लें।',
    spokenAliases: ['metformin', 'met formin', 'glycomet', 'sugar goli', 'diabetes'],
    ocrTokens: ['METFORMIN', 'GLYCOMET', '500MG', '500 MG'],
  },
  {
    canonicalName: 'EcoSprin',
    genericSalt: 'Aspirin Gastro-Resistant 75 mg',
    typicalDosage: '75 mg',
    trueMedicalPurpose: 'Blood thinner to prevent heart attack and stroke clots',
    trueMedicalPurposeHi: 'खून पतला करने और हार्ट अटैक या स्ट्रोक से बचाव के लिए',
    safetyWarning: 'Swallow whole with water after dinner; never crush or chew.',
    safetyWarningHi: 'रात के खाने के बाद पानी के साथ साबुत निगलें; इसे चबाएं नहीं।',
    spokenAliases: ['ecosprin', 'eco sprin', 'aspirin', 'heart goli', 'blood thinner'],
    ocrTokens: ['ECOSPRIN', 'ASPIRIN', '75MG', '75 MG'],
  },
  {
    canonicalName: 'Telmisartan',
    genericSalt: 'Telmisartan 40 mg',
    typicalDosage: '40 mg',
    trueMedicalPurpose: 'Blood Pressure Control and stroke prevention',
    trueMedicalPurposeHi: 'ब्लड प्रेशर कंट्रोल और स्ट्रोक से बचाव के लिए',
    safetyWarning: 'Take at the same time daily; monitor for dizziness when standing up.',
    safetyWarningHi: 'रोज़ एक ही समय पर लें; खड़े होने पर चक्कर आएं तो तुरंत बताएं।',
    spokenAliases: ['telmisartan', 'telma', 'telma 40', 'telmi', 'telsar'],
    ocrTokens: ['TELMISARTAN', 'TELMA', '40MG', '40 MG'],
  },
  {
    canonicalName: 'Dolo-650',
    genericSalt: 'Paracetamol 650 mg',
    typicalDosage: '650 mg',
    trueMedicalPurpose: 'Fever and mild-to-moderate body ache relief',
    trueMedicalPurposeHi: 'बुखार और हल्के बदन दर्द से राहत के लिए',
    safetyWarning: 'Do not exceed 3 tablets in 24 hours to protect the liver.',
    safetyWarningHi: '24 घंटे में 3 गोली से ज़्यादा न लें।',
    spokenAliases: ['dolo', 'dolo 650', 'paracetamol', 'crocin', 'fever', 'bukhar'],
    ocrTokens: ['DOLO', 'PARACETAMOL', '650', 'CROCIN'],
  },
  {
    canonicalName: 'Pan-40',
    genericSalt: 'Pantoprazole 40 mg',
    typicalDosage: '40 mg',
    trueMedicalPurpose: 'Acidity, gas, and stomach ulcer protection',
    trueMedicalPurposeHi: 'एसिडिटी, गैस और पेट की जलन से बचाव के लिए',
    safetyWarning: 'Best taken 30 minutes before breakfast on an empty stomach.',
    safetyWarningHi: 'सुबह खाली पेट नाश्ते से 30 मिनट पहले लेना सबसे अच्छा है।',
    spokenAliases: ['pan 40', 'pan40', 'pantop', 'pantoprazole', 'acidity', 'gas'],
    ocrTokens: ['PAN 40', 'PAN-40', 'PANTOP', 'PANTOPRAZOLE'],
  },
  {
    canonicalName: 'Atorvastatin',
    genericSalt: 'Atorvastatin 10 mg / 20 mg',
    typicalDosage: '10 mg',
    trueMedicalPurpose: 'Cholesterol lowering and heart/stroke protection',
    trueMedicalPurposeHi: 'कोलेस्ट्रॉल कम करने और दिल/स्ट्रोक की सुरक्षा के लिए',
    safetyWarning: 'Usually taken at night; report unexplained muscle pain.',
    safetyWarningHi: 'आमतौर पर रात में ली जाती है; मांसपेशियों में दर्द हो तो बताएं।',
    spokenAliases: ['atorvastatin', 'atorva', 'lipitor', 'cholesterol', 'storvas'],
    ocrTokens: ['ATORVASTATIN', 'ATORVA', 'STORVAS'],
  },
  {
    canonicalName: 'Clopidogrel',
    genericSalt: 'Clopidogrel 75 mg',
    typicalDosage: '75 mg',
    trueMedicalPurpose: 'Anti-platelet blood thinner for post-stroke and heart care',
    trueMedicalPurposeHi: 'स्ट्रोक और दिल की बीमारी के बाद खून के थक्के रोकने के लिए',
    safetyWarning: 'Do not skip doses without doctor advice; watch for unusual bruising.',
    safetyWarningHi: 'डॉक्टर से पूछे बिना यह दवा बंद न करें।',
    spokenAliases: ['clopidogrel', 'clopilet', 'plavix', 'clopivas', 'deplatt'],
    ocrTokens: ['CLOPIDOGREL', 'CLOPILET', 'DEPLATT', 'CLOPIVAS'],
  },
];

/**
 * Looks up a medicine from either spoken text or OCR text using BOTH exact substring
 * AND Levenshtein fuzzy similarity (>= 0.72) so mispronunciations like "zero doll",
 * "ketrol", "aclo fenac" automatically resolve to the true Indian medicine!
 */
export function lookupIndianDrugTruth(
  spokenText: string,
  ocrText = ''
): IndianDrugFact | null {
  const combined = `${spokenText} ${ocrText}`.toLowerCase().trim();
  if (!combined) return null;

  // 1. Direct substring match (highest precision)
  for (const drug of INDIAN_DRUG_KB) {
    if (
      drug.spokenAliases.some((a) => combined.includes(a.toLowerCase())) ||
      drug.ocrTokens.some((tok) => combined.includes(tok.toLowerCase()))
    ) {
      return drug;
    }
  }

  // 2. Fuzzy Levenshtein match over words and bigrams (handles heavy mispronunciation)
  const words = combined.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
  let bestDrug: IndianDrugFact | null = null;
  let bestScore = 0;

  for (const drug of INDIAN_DRUG_KB) {
    const candidates = [drug.canonicalName.toLowerCase(), ...drug.spokenAliases, ...drug.ocrTokens.map((t) => t.toLowerCase())];
    for (let i = 0; i < words.length; i++) {
      const unigram = words[i];
      const bigram = i < words.length - 1 ? `${words[i]} ${words[i + 1]}` : '';
      for (const cand of candidates) {
        const s1 = levenshteinSimilarity(unigram, cand);
        const s2 = bigram ? levenshteinSimilarity(bigram, cand) : 0;
        const score = Math.max(s1, s2);
        if (score > bestScore) {
          bestScore = score;
          bestDrug = drug;
        }
      }
    }
  }

  return bestScore >= 0.72 ? bestDrug : null;
}
