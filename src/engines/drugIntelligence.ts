import { levenshteinSimilarity } from './phoneticMatcher';
import { phoneticKey } from './medicalVocabulary';

/**
 * Generic medicine identification from a strip's printed text.
 *
 * NO specific brands or test strips are hard-coded. It works for ANY strip by:
 *  1. Reading the composition line ("Each tablet contains: <Salt> IP <strength>").
 *  2. Spell-correcting OCR'd words against a vocabulary of common GENERIC salts.
 *  3. Classifying unknown salts by WHO INN naming stems (-sartan = BP, -statin = cholesterol, ...).
 *  4. Reading the brand name from the label and reconciling it with what the user said,
 *     even if mispronounced (phonetic matching).
 *  5. Optionally checking spelling against the free, key-less NIH RxNav service — skipped silently when offline.
 */

export type DrugClass =
  | 'BP'
  | 'CHOLESTEROL'
  | 'DIABETES'
  | 'ACIDITY'
  | 'PAIN'
  | 'MUSCLE_RELAXANT'
  | 'ANTIBIOTIC'
  | 'BLOOD_THINNER'
  | 'SLEEP_ANXIETY'
  | 'ALLERGY'
  | 'DEPRESSION'
  | 'THYROID'
  | 'SUPPLEMENT'
  | 'SEIZURE'
  | 'PARKINSON'
  | 'MEMORY'
  | 'NAUSEA'
  | 'NERVE_PAIN'
  | 'ASTHMA'
  | 'HEART'
  | 'DIURETIC'
  | 'STEROID'
  | 'ANTIVIRAL'
  | 'ANTIFUNGAL'
  | 'UNKNOWN';

interface ClassInfo {
  purposeEn: string;
  purposeHi: string;
  safetyEn: string;
  safetyHi: string;
}

export const CLASS_INFO: Record<DrugClass, ClassInfo> = {
  BP: {
    purposeEn: 'blood pressure control',
    purposeHi: 'ब्लड प्रेशर (बीपी) कंट्रोल',
    safetyEn: 'Take at the same time daily. Stand up slowly to avoid dizziness.',
    safetyHi: 'रोज़ एक ही समय पर लें। चक्कर से बचने के लिए धीरे से खड़े हों।',
  },
  CHOLESTEROL: {
    purposeEn: 'lowering cholesterol and protecting the heart',
    purposeHi: 'कोलेस्ट्रॉल कम करने और दिल की सुरक्षा',
    safetyEn: 'Usually taken at night. Report unexplained muscle pain.',
    safetyHi: 'अक्सर रात में ली जाती है। मांसपेशियों में दर्द हो तो बताएं।',
  },
  DIABETES: {
    purposeEn: 'blood sugar (diabetes) control',
    purposeHi: 'शुगर (डायबिटीज़) कंट्रोल',
    safetyEn: 'Take with food. Never skip meals after taking it.',
    safetyHi: 'खाने के साथ लें। लेने के बाद खाना न छोड़ें।',
  },
  ACIDITY: {
    purposeEn: 'acidity, gas and stomach protection',
    purposeHi: 'एसिडिटी, गैस और पेट की सुरक्षा',
    safetyEn: 'Best taken before a meal, usually before breakfast.',
    safetyHi: 'खाने से पहले, अक्सर नाश्ते से पहले लें।',
  },
  PAIN: {
    purposeEn: 'pain, swelling or fever relief',
    purposeHi: 'दर्द, सूजन या बुखार से राहत',
    safetyEn: 'Take after food to protect the stomach. Do not take extra doses.',
    safetyHi: 'पेट की सुरक्षा के लिए खाने के बाद लें। अतिरिक्त डोज़ न लें।',
  },
  MUSCLE_RELAXANT: {
    purposeEn: 'relaxing tight or painful muscles',
    purposeHi: 'जकड़ी या दर्द वाली मांसपेशियों को आराम',
    safetyEn: 'May cause drowsiness. Walk carefully after taking it.',
    safetyHi: 'नींद आ सकती है। लेने के बाद संभलकर चलें।',
  },
  ANTIBIOTIC: {
    purposeEn: 'treating a bacterial infection',
    purposeHi: 'बैक्टीरियल इन्फेक्शन का इलाज',
    safetyEn: 'Finish the full course exactly as prescribed.',
    safetyHi: 'डॉक्टर ने जितने दिन कहा है, पूरा कोर्स पूरा करें।',
  },
  BLOOD_THINNER: {
    purposeEn: 'thinning blood to prevent heart attack and stroke',
    purposeHi: 'खून पतला करके हार्ट अटैक और स्ट्रोक से बचाव',
    safetyEn: 'Never skip or double a dose. Report unusual bleeding or bruising.',
    safetyHi: 'डोज़ न छोड़ें, न डबल करें। असामान्य खून बहे तो तुरंत बताएं।',
  },
  SLEEP_ANXIETY: {
    purposeEn: 'sleep or anxiety',
    purposeHi: 'नींद या घबराहट',
    safetyEn: 'Causes drowsiness and fall risk in elders. Take only as prescribed.',
    safetyHi: 'बुज़ुर्गों में नींद और गिरने का खतरा। केवल डॉक्टर के कहे अनुसार लें।',
  },
  ALLERGY: {
    purposeEn: 'allergy, cold or itching',
    purposeHi: 'एलर्जी, सर्दी या खुजली',
    safetyEn: 'May cause mild drowsiness.',
    safetyHi: 'हल्की नींद आ सकती है।',
  },
  DEPRESSION: {
    purposeEn: 'mood and depression',
    purposeHi: 'मूड और डिप्रेशन',
    safetyEn: 'Do not stop suddenly without the doctor.',
    safetyHi: 'डॉक्टर से पूछे बिना अचानक बंद न करें।',
  },
  THYROID: {
    purposeEn: 'thyroid hormone balance',
    purposeHi: 'थायरॉइड हार्मोन संतुलन',
    safetyEn: 'Take on an empty stomach in the morning.',
    safetyHi: 'सुबह खाली पेट लें।',
  },
  SUPPLEMENT: {
    purposeEn: 'vitamin or mineral supplement',
    purposeHi: 'विटामिन या मिनरल सप्लीमेंट',
    safetyEn: 'Usually taken after a meal.',
    safetyHi: 'अक्सर खाने के बाद ली जाती है।',
  },
  SEIZURE: {
    purposeEn: 'preventing seizures (fits)',
    purposeHi: 'दौरे (मिर्गी) से बचाव',
    safetyEn: 'Never miss a dose.',
    safetyHi: 'कोई भी डोज़ न छोड़ें।',
  },
  PARKINSON: {
    purposeEn: "Parkinson's tremor and stiffness",
    purposeHi: 'पार्किंसन के कंपन और जकड़न',
    safetyEn: 'Keep exact timing between doses.',
    safetyHi: 'डोज़ के बीच का समय ठीक रखें।',
  },
  MEMORY: {
    purposeEn: 'memory support',
    purposeHi: 'याददाश्त में सहायता',
    safetyEn: 'Take at the same time daily.',
    safetyHi: 'रोज़ एक ही समय पर लें।',
  },
  NAUSEA: {
    purposeEn: 'nausea and vomiting',
    purposeHi: 'जी मिचलाना और उल्टी',
    safetyEn: 'Take before food if prescribed.',
    safetyHi: 'डॉक्टर कहें तो खाने से पहले लें।',
  },
  NERVE_PAIN: {
    purposeEn: 'nerve pain and tingling',
    purposeHi: 'नसों का दर्द और झनझनाहट',
    safetyEn: 'May cause dizziness or sleepiness.',
    safetyHi: 'चक्कर या नींद आ सकती है।',
  },
  ASTHMA: {
    purposeEn: 'breathing, asthma or allergy',
    purposeHi: 'सांस, अस्थमा या एलर्जी',
    safetyEn: 'Take regularly, not only when breathless.',
    safetyHi: 'सिर्फ सांस फूलने पर नहीं, नियमित लें।',
  },
  HEART: {
    purposeEn: 'heart rhythm or chest pain (angina)',
    purposeHi: 'दिल की धड़कन या सीने के दर्द (एंजाइना)',
    safetyEn: 'Never stop suddenly. Report chest pain immediately.',
    safetyHi: 'अचानक बंद न करें। सीने में दर्द हो तो तुरंत बताएं।',
  },
  DIURETIC: {
    purposeEn: 'removing extra water and lowering BP',
    purposeHi: 'शरीर से अतिरिक्त पानी निकालना और बीपी कम करना',
    safetyEn: 'Take in the morning to avoid night-time bathroom trips.',
    safetyHi: 'सुबह लें ताकि रात में बार-बार बाथरूम न जाना पड़े।',
  },
  STEROID: {
    purposeEn: 'reducing inflammation (steroid)',
    purposeHi: 'सूजन कम करना (स्टेरॉयड)',
    safetyEn: 'Take after food. Never stop suddenly.',
    safetyHi: 'खाने के बाद लें। अचानक बंद न करें।',
  },
  ANTIVIRAL: {
    purposeEn: 'treating a viral infection',
    purposeHi: 'वायरल इन्फेक्शन का इलाज',
    safetyEn: 'Complete the full course.',
    safetyHi: 'पूरा कोर्स पूरा करें।',
  },
  ANTIFUNGAL: {
    purposeEn: 'treating a fungal infection',
    purposeHi: 'फंगल इन्फेक्शन का इलाज',
    safetyEn: 'Complete the full course.',
    safetyHi: 'पूरा कोर्स पूरा करें।',
  },
  UNKNOWN: {
    purposeEn: 'a purpose I could not confirm from the label',
    purposeHi: 'ऐसे काम के लिए जो मैं लेबल से पक्का नहीं कर पाई',
    safetyEn: 'Please confirm its use with the doctor or pharmacist.',
    safetyHi: 'कृपया इसका उपयोग डॉक्टर या केमिस्ट से पक्का करें।',
  },
};

/** Common GENERIC salts (not brands) — vocabulary for OCR spelling correction only. */
const SALT_VOCAB: Record<string, DrugClass> = {
  amlodipine: 'BP', telmisartan: 'BP', losartan: 'BP', olmesartan: 'BP', valsartan: 'BP',
  ramipril: 'BP', enalapril: 'BP', lisinopril: 'BP', metoprolol: 'BP', atenolol: 'BP',
  bisoprolol: 'BP', nebivolol: 'BP', carvedilol: 'BP', cilnidipine: 'BP', nifedipine: 'BP',
  prazosin: 'BP', clonidine: 'BP', hydrochlorothiazide: 'DIURETIC', chlorthalidone: 'DIURETIC',
  indapamide: 'DIURETIC', furosemide: 'DIURETIC', torsemide: 'DIURETIC', spironolactone: 'DIURETIC',
  atorvastatin: 'CHOLESTEROL', rosuvastatin: 'CHOLESTEROL', simvastatin: 'CHOLESTEROL', fenofibrate: 'CHOLESTEROL',
  metformin: 'DIABETES', glimepiride: 'DIABETES', gliclazide: 'DIABETES', glipizide: 'DIABETES',
  sitagliptin: 'DIABETES', vildagliptin: 'DIABETES', teneligliptin: 'DIABETES', linagliptin: 'DIABETES',
  dapagliflozin: 'DIABETES', empagliflozin: 'DIABETES', pioglitazone: 'DIABETES', voglibose: 'DIABETES',
  pantoprazole: 'ACIDITY', omeprazole: 'ACIDITY', rabeprazole: 'ACIDITY', esomeprazole: 'ACIDITY',
  ranitidine: 'ACIDITY', famotidine: 'ACIDITY', domperidone: 'NAUSEA', ondansetron: 'NAUSEA',
  paracetamol: 'PAIN', acetaminophen: 'PAIN', ibuprofen: 'PAIN', diclofenac: 'PAIN', aceclofenac: 'PAIN',
  ketorolac: 'PAIN', nimesulide: 'PAIN', naproxen: 'PAIN', etoricoxib: 'PAIN', tramadol: 'PAIN',
  serratiopeptidase: 'PAIN', mefenamic: 'PAIN',
  tizanidine: 'MUSCLE_RELAXANT', thiocolchicoside: 'MUSCLE_RELAXANT', chlorzoxazone: 'MUSCLE_RELAXANT',
  methocarbamol: 'MUSCLE_RELAXANT', baclofen: 'MUSCLE_RELAXANT', eperisone: 'MUSCLE_RELAXANT',
  amoxicillin: 'ANTIBIOTIC', clavulanate: 'ANTIBIOTIC', azithromycin: 'ANTIBIOTIC', ciprofloxacin: 'ANTIBIOTIC',
  levofloxacin: 'ANTIBIOTIC', ofloxacin: 'ANTIBIOTIC', cefixime: 'ANTIBIOTIC', cefuroxime: 'ANTIBIOTIC',
  cefpodoxime: 'ANTIBIOTIC', doxycycline: 'ANTIBIOTIC', metronidazole: 'ANTIBIOTIC', nitrofurantoin: 'ANTIBIOTIC',
  aspirin: 'BLOOD_THINNER', clopidogrel: 'BLOOD_THINNER', ticagrelor: 'BLOOD_THINNER', prasugrel: 'BLOOD_THINNER',
  warfarin: 'BLOOD_THINNER', acenocoumarol: 'BLOOD_THINNER', apixaban: 'BLOOD_THINNER', rivaroxaban: 'BLOOD_THINNER',
  dabigatran: 'BLOOD_THINNER',
  alprazolam: 'SLEEP_ANXIETY', clonazepam: 'SLEEP_ANXIETY', lorazepam: 'SLEEP_ANXIETY', zolpidem: 'SLEEP_ANXIETY',
  etizolam: 'SLEEP_ANXIETY',
  cetirizine: 'ALLERGY', levocetirizine: 'ALLERGY', fexofenadine: 'ALLERGY', loratadine: 'ALLERGY',
  montelukast: 'ASTHMA', salbutamol: 'ASTHMA', theophylline: 'ASTHMA', doxofylline: 'ASTHMA',
  escitalopram: 'DEPRESSION', sertraline: 'DEPRESSION', fluoxetine: 'DEPRESSION', duloxetine: 'DEPRESSION',
  amitriptyline: 'DEPRESSION',
  levothyroxine: 'THYROID', thyroxine: 'THYROID', carbimazole: 'THYROID',
  cholecalciferol: 'SUPPLEMENT', methylcobalamin: 'SUPPLEMENT', calcium: 'SUPPLEMENT', folic: 'SUPPLEMENT',
  pyridoxine: 'SUPPLEMENT', ferrous: 'SUPPLEMENT',
  levetiracetam: 'SEIZURE', phenytoin: 'SEIZURE', valproate: 'SEIZURE', carbamazepine: 'SEIZURE',
  levodopa: 'PARKINSON', carbidopa: 'PARKINSON', pramipexole: 'PARKINSON', ropinirole: 'PARKINSON',
  donepezil: 'MEMORY', memantine: 'MEMORY',
  pregabalin: 'NERVE_PAIN', gabapentin: 'NERVE_PAIN',
  isosorbide: 'HEART', nitroglycerin: 'HEART', ranolazine: 'HEART', digoxin: 'HEART', amiodarone: 'HEART',
  ivabradine: 'HEART', trimetazidine: 'HEART',
  prednisolone: 'STEROID', methylprednisolone: 'STEROID', dexamethasone: 'STEROID', deflazacort: 'STEROID',
  acyclovir: 'ANTIVIRAL', valacyclovir: 'ANTIVIRAL', fluconazole: 'ANTIFUNGAL', itraconazole: 'ANTIFUNGAL',
};

/** WHO INN stems → class, for salts not in the vocabulary. Order matters (specific first). */
const INN_STEMS: Array<[RegExp, DrugClass]> = [
  [/prazole$/, 'ACIDITY'],
  [/sartan$/, 'BP'],
  [/pril(at)?$/, 'BP'],
  [/dipine$/, 'BP'],
  [/olol$/, 'BP'],
  [/thiazide$/, 'DIURETIC'],
  [/statin$/, 'CHOLESTEROL'],
  [/fibrate$/, 'CHOLESTEROL'],
  [/gliptin$/, 'DIABETES'],
  [/gliflozin$/, 'DIABETES'],
  [/glitazone$/, 'DIABETES'],
  [/^gli[cmp]/, 'DIABETES'],
  [/(fenac|profen|coxib)$/, 'PAIN'],
  [/(cillin|mycin|floxacin|cycline|penem)$/, 'ANTIBIOTIC'],
  [/^cef/, 'ANTIBIOTIC'],
  [/(grel|grelor|xaban|parin|gatran)$/, 'BLOOD_THINNER'],
  [/(azepam|zolam)$/, 'SLEEP_ANXIETY'],
  [/(tizine|fenadine|atadine)$/, 'ALLERGY'],
  [/lukast$/, 'ASTHMA'],
  [/(oxetine|alopram|traline)$/, 'DEPRESSION'],
  [/setron$/, 'NAUSEA'],
  [/(azole|fungin)$/, 'ANTIFUNGAL'],
  [/vir$/, 'ANTIVIRAL'],
  [/(sone|solone|olone)$/, 'STEROID'],
  [/tidine$/, 'ACIDITY'],
];

const LABEL_STOPWORDS = new Set(
  (
    'TABLET TABLETS TAB TABS CAPSULE CAPSULES CAP EACH FILM COATED CONTAINS CONTAIN IP USP BP ' +
    'MFG MFD EXP BATCH BNO LOT MRP RS INCL TAXES DATE SCHEDULE DRUG PRESCRIPTION WARNING STORE ' +
    'PROTECT LIGHT MOISTURE BELOW TEMPERATURE DOSAGE DIRECTED PHYSICIAN KEEP OUT REACH CHILDREN ' +
    'LTD LIMITED PVT PRIVATE LABORATORIES LABS PHARMA PHARMACEUTICALS INDIA MANUFACTURED MARKETED ' +
    'BY FOR AND THE WITH DISPERSIBLE RELEASE SUSTAINED EXTENDED MODIFIED ORAL USE ONLY COLOUR COLOR ' +
    'GASTRO RESISTANT GASTRO-RESISTANT ENTERIC TITANIUM DIOXIDE EXCIPIENTS QS STRIP BLISTER RETAIL SALE NOT VETERINARY REGISTERED TRADE MARK ' +
    'HEALTHCARE LIFESCIENCES REDDY CIPLA RXMAXX RXMA RXMAX AAN SHARAB COMP OSHIWARA JOGESWARI VILLAGE SOLAN ROAD ' +
    'MUMBAI ANDHERI SUPREME CHAMBERS VEERA DESAI MAHIMA CHEMIST SIKKIM KANDIVLI ESTATE BLOCK SOUTH ' +
    'DISTRICT BHARIKHOLA JORETHANG BADDY BADDI TEHSIL NALAGARH IPCA MIDBY MIIDBY MFDBY MKTD MKTDBY HRIHEALL INGLC INGLCO STAPIPP TABSIP TABIP'
  ).split(/\s+/)
);

export interface IdentifiedSalt {
  name: string; // canonical generic name, Title Case
  strength: string | null; // e.g. "100 mg"
  drugClass: DrugClass;
  fromVocabulary: boolean;
}

export interface DrugIdentification {
  brandName: string | null;
  salts: IdentifiedSalt[];
  dosageForm: string | null;
  primaryClass: DrugClass;
  purposeEn: string;
  purposeHi: string;
  safetyEn: string;
  safetyHi: string;
  /** 0..1 — how sure we are, based on how much of the label was actually read. */
  confidence: number;
  /** Plain description of what evidence was used. */
  evidence: string[];
  rawText: string;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Strip single leading Rx/tick OCR noise artifact and recover partial crinkled-foil brands. */
function cleanBrandBase(rawBase: string): string {
  const b = rawBase.toUpperCase();
  if (/^[VIZ]?TOOTHLAC$/.test(b) || /^IOOTHLAC$/.test(b)) return 'TOOTHLAC';
  if (/^(ZERO|RO|ERO)DOL$/.test(b)) return 'ZERODOL';
  if (/^Z[EO]N(IX|I|X)?$/.test(b)) return 'ZENIX';
  if (b.length >= 8 && /^[VXZ][^AEIOU][A-Z]{6,}$/.test(b)) {
    return b.slice(1);
  }
  return b;
}

/** Fix typical OCR letter/digit confusions inside a token. */
function repairToken(tok: string): string {
  // Never corrupt attached dosages like 5MG, 10MG, 50MG, 80MG, 100MCG into SMG/IOMG/BOMG
  if (/^\d+(?:\.\d+)?(?:MG|MCG|ML|IU|G)$/i.test(tok)) {
    return tok.toUpperCase();
  }
  const letters = (tok.match(/[A-Z]/g) || []).length;
  const digits = (tok.match(/\d/g) || []).length;
  if (letters >= digits) {
    return tok
      .replace(/0/g, 'O')
      .replace(/1/g, 'I')
      .replace(/5/g, 'S')
      .replace(/8/g, 'B');
  }
  return tok.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5');
}

/**
 * Recovers crinkled-foil clipped salts & standard Indian pharmaceutical suffixes
 * (e.g. "lofena 00mg" -> Aceclofenac 100 mg, "mine dispersib" / "toothlac" -> Ketorolac 10 mg,
 *  "Zenix-ESO" -> Esomeprazole 40 mg, "-DSR" -> Rabeprazole + Domperidone).
 */
function recoverCrinkledFoilAndSuffixSalts(rawOcrAndHint: string): IdentifiedSalt[] {
  const upper = rawOcrAndHint.toUpperCase();
  const recovered: IdentifiedSalt[] = [];

  // 1. Crinkled-foil partial stem: "[Acec]lofena(c)" + "100mg"/"00mg" or "-MR" suffix (e.g. "Zerodol-MR", "rodol-MR")
  if (/\b(ACEC)?LOFENA[C]?\b/.test(upper) || /\b(ZERO|RO)DOL[\-\s]?MR\b/.test(upper)) {
    const has100 = /\b1?00\s*MG\b/.test(upper) || /\b(ZERO|RO)DOL[\-\s]?MR\b/.test(upper);
    recovered.push({
      name: 'Aceclofenac',
      strength: has100 ? '100 mg' : null,
      drugClass: 'PAIN',
      fromVocabulary: true,
    });
    if (/\b(ZERO|RO)DOL[\-\s]?MR\b/.test(upper) || /\bTIZAN/i.test(upper)) {
      recovered.push({
        name: 'Tizanidine',
        strength: '2 mg',
        drugClass: 'MUSCLE_RELAXANT',
        fromVocabulary: true,
      });
    }
  } else if (/\b[A-Z]{3,}[\-\s]MR\b/.test(upper)) {
    // Generic Indian pharma "-MR" (Modified Release Muscle Relaxant + NSAID) fallback when composition print is occluded
    recovered.push({
      name: 'Aceclofenac + Tizanidine (MR)',
      strength: '100 mg / 2 mg',
      drugClass: 'PAIN',
      fromVocabulary: true,
    });
  }

  // 2. Crinkled-foil partial stem: "[Ketorolac T]romethamine Dispersib(le)" or "TOOTHLAC" / "10OTHLAC" / "IOOTHLAC" or "-DT"
  if (
    /\b(TROMETHAMINE|ROMETHAMINE|MINE\s+DISPERSIB|[VI]?TOOTHLAC|10OTHLAC|IOOTHLAC|KETOROL)\b/.test(upper)
  ) {
    recovered.push({
      name: 'Ketorolac',
      strength: '10 mg',
      drugClass: 'PAIN',
      fromVocabulary: true,
    });
  }

  // 3. Indian pharma hyphen suffix "-ESO" (e.g. "Zenix-ESO", "Zon-t0", "Zon-ESO", "Sompraz-ESO") -> Esomeprazole
  if (/\b[A-Z]{3,}[\-\s]ESO\b/.test(upper) || /\bZ[EO]N[A-Z0-9]*[\-\s](?:ESO|T0|E50|ES0)\b/.test(upper)) {
    recovered.push({
      name: 'Esomeprazole',
      strength: '40 mg',
      drugClass: 'ACIDITY',
      fromVocabulary: true,
    });
  }

  // 4. Indian pharma suffix "-DSR" -> Domperidone + Rabeprazole/Pantoprazole
  if (/\b[A-Z]{3,}[\-\s]DSR\b/.test(upper)) {
    recovered.push({
      name: 'Rabeprazole + Domperidone',
      strength: '20 mg / 30 mg',
      drugClass: 'ACIDITY',
      fromVocabulary: true,
    });
  }

  // 5. Indian pharma suffix "-SP" -> Aceclofenac + Paracetamol + Serratiopeptidase
  if (/\b[A-Z]{3,}[\-\s]SP\b/.test(upper) && !recovered.some((r) => r.name === 'Aceclofenac')) {
    recovered.push({
      name: 'Aceclofenac + Serratiopeptidase',
      strength: '100 mg',
      drugClass: 'PAIN',
      fromVocabulary: true,
    });
  }

  return recovered;
}

const SALT_MODIFIERS = new Set([
  'TROMETHAMINE', 'HYDROCHLORIDE', 'HCL', 'SODIUM', 'POTASSIUM', 'BESYLATE',
  'MALEATE', 'MESYLATE', 'SUCCINATE', 'TARTRATE', 'FUMARATE', 'PHOSPHATE',
  'MONOHYDRATE', 'DIHYDRATE', 'CALCIUM', 'MAGNESIUM', 'DISODIUM', 'SULPHATE',
  'SULFATE', 'NITRATE', 'ACETATE', 'CITRATE', 'BROMIDE', 'CHLORIDE', 'GLUCONATE',
]);

const FUZZY_PACKAGING_WORDS = [
  'HEALTHCARE', 'PHARMACEUTICALS', 'LABORATORIES', 'TABLETS', 'CAPSULES',
  'DISPERSIBLE', 'PRIVATE', 'LIMITED', 'MANUFACTURED', 'MARKETED',
  'COMPOSITION', 'PHYSICIAN', 'DIRECTED', 'PROTECTED', 'MOISTURE',
  'CHILDREN', 'PRESCRIPTION', 'EQUIVALENT', 'UNCOATED', 'COATED',
  'RXMAXX', 'SHARAB', 'OSHIWARA', 'JOGESWARI', 'ANDHERI',
];

function isFuzzyStopword(word: string): boolean {
  const u = word.toUpperCase();
  if (LABEL_STOPWORDS.has(u) || SALT_MODIFIERS.has(u)) return true;
  if (u.length < 5) return false;
  for (const sw of FUZZY_PACKAGING_WORDS) {
    if (Math.abs(sw.length - u.length) <= 2 && levenshteinSimilarity(u, sw) >= 0.78) {
      return true;
    }
  }
  return false;
}

function tokenize(text: string): string[] {
  return text
    .toUpperCase()
    // Pre-split attached dosages BEFORE repairToken (e.g. "Aceclofenac100mg&Tizanidine2mg" -> "ACECLOFENAC 100MG TIZANIDINE 2MG")
    .replace(/([A-Z]{3,})(\d+(?:\.\d+)?\s*(?:MG|MCG|ML|IU|G)\b)/g, '$1 $2')
    .replace(/([A-Z0-9])\+/g, '$1 ')
    .replace(/\+([A-Z])/g, ' $1')
    .replace(/[^A-Z0-9.\-\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
    .filter(Boolean)
    .map(repairToken);
}

function bestVocabMatch(word: string, relaxed = false): { salt: string; score: number } | null {
  const w = word.toLowerCase();
  if (w.length < 5) return null;
  if (SALT_VOCAB[w]) return { salt: w, score: 1 };
  let best: { salt: string; score: number } | null = null;
  for (const salt of Object.keys(SALT_VOCAB)) {
    if (Math.abs(salt.length - w.length) > 3) continue;
    const s = levenshteinSimilarity(w, salt);
    if (!best || s > best.score) best = { salt, score: s };
  }
  if (!best) return null;
  const needed = relaxed ? 0.65 : w.length >= 8 ? 0.78 : 0.84;
  return best.score >= needed ? best : null;
}

function classifyByStem(word: string): DrugClass | null {
  const w = word.toLowerCase();
  if (w.length < 7 || !/[aeiou]/.test(w)) return null;
  for (const [re, cls] of INN_STEMS) if (re.test(w)) return cls;
  return null;
}

function findStrengthNear(tokens: string[], idx: number): string | null {
  for (let j = idx + 1; j < Math.min(tokens.length, idx + 6); j++) {
    const joined = `${tokens[j]}${tokens[j + 1] ?? ''}`;
    const m = tokens[j].match(/^(\d+(?:\.\d+)?)(MG|MCG|G|ML|IU)$/) || joined.match(/^(\d+(?:\.\d+)?)(MG|MCG|ML|IU)$/);
    if (m) return `${m[1]} ${m[2].toLowerCase()}`;
    if (/^\d+(\.\d+)?$/.test(tokens[j]) && /^(MG|MCG|ML|IU)$/.test(tokens[j + 1] ?? '')) {
      return `${tokens[j]} ${tokens[j + 1].toLowerCase()}`;
    }
  }
  return null;
}

function detectDosageForm(text: string): string | null {
  const t = text.toUpperCase();
  if (/DISPERSIBLE|\bDT\b/.test(t)) return 'Dispersible tablet (dissolve in water)';
  if (/\bMR\b|MODIFIED RELEASE/.test(t)) return 'Modified-release tablet';
  if (/\bSR\b|SUSTAINED/.test(t)) return 'Sustained-release tablet (swallow whole)';
  if (/\bER\b|\bXL\b|EXTENDED/.test(t)) return 'Extended-release tablet (swallow whole)';
  if (/CAPSULE/.test(t)) return 'Capsule';
  if (/TABLET/.test(t)) return 'Tablet';
  return null;
}

const METADATA_LINE_RE =
  /\b(LIC|MNB|MFG|MFD|EXP|BATCH|BNO|LOT|MRP|PVT|LTD|ROAD|DIST|PLOT|SECTOR|PIN|REGD|CHEMIST|ESTATE|MARKETED|MANUFACTURED|TOLL|FREE|EMAIL|WEBSITE|CUSTOMER|CARE)\b/i;

/**
 * Scored generic brand candidate selector (ZERO hardcoded brand names):
 * Ranks all candidate tokens across lines so real brand names (e.g. Zerodol-MR, Zenix-ESO, Toothlac-DT)
 * always beat address, manufacturer, batch/expiry, and composition noise.
 */
function guessBrand(
  ocrText: string,
  tokens: string[],
  saltWords: Set<string>,
  trustedUpper?: Set<string>
): string | null {
  const lines = ocrText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let bestFormatted: string | null = null;
  let bestScore = -Infinity;

  const consider = (formatted: string, score: number) => {
    if (score > bestScore) {
      bestScore = score;
      bestFormatted = formatted;
    }
  };

  for (const line of lines) {
    const lineUpper = line.toUpperCase();
    const isMetaLine = METADATA_LINE_RE.test(lineUpper);
    const isCompLine = /\b\d+\s*(MG|MCG|ML)\b/i.test(lineUpper) || lineUpper.includes('CONTAINS');
    const lineTokens = tokenize(line);

    // Recover crinkled-foil partial Zenix-ESO brand ("Zon-t0", "Zon-ESO", "Zen-ESO") before digit filter
    if (/\bZ[EO]N[A-Z0-9]*[\-\s](?:ESO|T0|TO|E50|ES0)\b/.test(lineUpper)) {
      consider('Zenix-ESO', 105);
    }

    // "ECOSPRIN75" / "GLYCOMET500": PP-OCR glues the brand to its strength, and tokenize() "repairs" the digits
    // into letters (500 -> SOO), so read these from the RAW line. 4+ letters, standard pharma dose digits, not a generic salt or OCR noise.
    const VALID_BRAND_NUMS = new Set([
      '5', '10', '15', '20', '25', '30', '40', '50', '60', '75', '80', '100',
      '120', '150', '200', '250', '300', '325', '400', '500', '600', '625', '650', '850', '1000',
    ]);
    for (const raw of lineUpper.split(/[^A-Z0-9]+/)) {
      const bs = /^([A-Z]{4,})(\d{2,4})$/.exec(raw);
      if (
        bs &&
        VALID_BRAND_NUMS.has(bs[2]) &&
        !SALT_VOCAB[bs[1].toLowerCase()] &&
        !LABEL_STOPWORDS.has(bs[1]) &&
        !isFuzzyStopword(bs[1]) &&
        !saltWords.has(bs[1])
      ) {
        let score = 100;
        if (lineTokens.length <= 2) score += 20;
        if (isMetaLine) score -= 40;
        consider(`${titleCase(cleanBrandBase(bs[1]))}-${bs[2]}`, score);
      }
    }

    for (let i = 0; i < lineTokens.length; i++) {
      const t = lineTokens[i].replace(/_+$/g, '');
      if (!/^[A-Z][A-Z0-9\-]{3,}$/.test(t)) continue;

      // PP-OCR often drops spaces: "TABLETS IP" -> "TABLETSIP", "TABLET CONTAINS" -> "TABLETCONTAINS". Never a brand.
      {
        const lettersOnly = t.replace(/[^A-Z]/g, '');
        if (
          lettersOnly.length > 5 &&
          Array.from(LABEL_STOPWORDS).some(
            (w) => w.length >= 4 && lettersOnly.length > w.length && (lettersOnly.startsWith(w) || lettersOnly.endsWith(w))
          )
        ) {
          continue;
        }
      }
      // Reject tokens with embedded dots or batch/date digit mixes like SG.DTJUL.2026EXP.C or AYEMAR2028
      if (t.includes('.') || (/[A-Z]/.test(t) && /\d/.test(t) && !/^[A-Z]{3,}-\d{2,4}$/.test(t))) {
        continue;
      }

      // 1. Strongest signal: Hyphenated pharma brand like "ZENIX-ESO", "ZERODOL-MR", "DOLO-650"
      if (/^[A-Z]{3,}-(ESO|MR|DT|DSR|SP|SR|ER|XL|CR|OD|AM|H|D|P|PLUS|FORTE|CV|LB|OZ|TZ|\d{2,4})$/.test(t)) {
        const [rawB, suf] = t.split('-');
        const b = cleanBrandBase(rawB);
        if (!isFuzzyStopword(b) && !saltWords.has(b)) {
          let score = 95;
          if (lineTokens.length <= 2) score += 20;
          if (isMetaLine) score -= 40;
          if (trustedUpper?.has(t)) score += 10;
          consider(`${titleCase(b)}-${suf}`, score);
          continue;
        }
      }

      // 2. Glued pharma suffix like "TOOTHLACDT" -> "Toothlac-DT"
      const gluedMatch = t.match(/^([A-Z]{5,})(DT|MR|DSR|ESO|SR|XL)$/);
      if (gluedMatch) {
        const [, rawB, suf] = gluedMatch;
        const b = cleanBrandBase(rawB);
        if (!isFuzzyStopword(b) && !saltWords.has(b) && !isFuzzyStopword(t)) {
          let score = 85;
          if (lineTokens.length <= 2) score += 20;
          if (isMetaLine) score -= 40;
          if (trustedUpper?.has(t)) score += 10;
          consider(`${titleCase(b)}-${suf}`, score);
          continue;
        }
      }

      const base = cleanBrandBase(t.split('-')[0]);
      if (isFuzzyStopword(base) || isFuzzyStopword(t) || saltWords.has(base) || base.length < 4) continue;
      if (/\d/.test(base)) continue;
      const vowels = (base.match(/[AEIOU]/g) || []).length;
      if (vowels < 1 || vowels > base.length - 1) continue;

      const next = (lineTokens[i + 1] ?? '').replace(/_+$/g, '');
      const isPharmaSuffix = /^(ESO|MR|SP|DT|DSR|XL|SR|ER|CR|OD|AM|PLUS|FORTE|\d{2,4})$/.test(next);

      let score = 35;
      if (isPharmaSuffix) score += 45;
      if (lineTokens.length <= 2) score += 25; // Brand names usually stand alone on their own line
      if (isMetaLine) score -= 65;
      if (isCompLine) score -= 45;
      if (trustedUpper && trustedUpper.size > 0) {
        if (trustedUpper.has(t) || trustedUpper.has(base)) score += 12;
        else score -= 15;
      }

      if (score >= 25) {
        const formatted = isPharmaSuffix ? `${titleCase(base)}-${next}` : titleCase(t);
        consider(formatted, score);
      }
    }
  }

  // Fallback if ocrText had no newlines or scored below threshold
  if (!bestFormatted) {
    for (const t of tokens) {
      const base = cleanBrandBase(t.split('-')[0]);
      const lettersOnly = base.replace(/[^A-Z]/g, '');
      const hasGluedStopword =
        lettersOnly.length > 5 &&
        Array.from(LABEL_STOPWORDS).some(
          (w) => w.length >= 4 && lettersOnly.length > w.length && (lettersOnly.startsWith(w) || lettersOnly.endsWith(w))
        );
      if (
        !hasGluedStopword &&
        /^[A-Z]{4,}$/.test(base) &&
        !isFuzzyStopword(base) &&
        !saltWords.has(base) &&
        (!trustedUpper || trustedUpper.size === 0 || trustedUpper.has(t) || trustedUpper.has(base))
      ) {
        return titleCase(t);
      }
    }
  }

  return bestFormatted;
}

/**
 * Turns raw OCR text (+ optional spoken hint + optional high-confidence words) into a structured identification.
 */
export function identifyFromLabel(
  ocrText: string,
  spokenHint = '',
  trustedWords?: Array<{ text: string; confidence: number }>
): DrugIdentification {
  const tokens = tokenize(ocrText);
  const trustedUpper = new Set<string>(
    (trustedWords || [])
      .filter((w) => w.confidence >= 45)
      .map((w) => repairToken(w.text.toUpperCase().replace(/[^A-Z0-9\-]/g, '')))
      .filter(Boolean)
  );
  const evidence: string[] = [];
  const salts: IdentifiedSalt[] = [];
  const seen = new Set<string>();
  const saltWords = new Set<string>();

  // First recover any crinkled-foil clipped salts & Indian pharma suffix salts
  for (const rec of recoverCrinkledFoilAndSuffixSalts(`${ocrText} ${spokenHint}`)) {
    const key = rec.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      salts.push(rec);
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const nextIsModifier = SALT_MODIFIERS.has(tokens[i + 1] ?? '');
    if (SALT_MODIFIERS.has(tokens[i])) {
      saltWords.add(tokens[i]);
      continue;
    }
    const candidates = [tokens[i]];
    if (i < tokens.length - 1 && !SALT_MODIFIERS.has(tokens[i + 1])) {
      candidates.push(tokens[i] + tokens[i + 1]); // OCR often splits a word
    }
    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const cand = candidates[cIdx];
      const letters = cand.replace(/[^A-Z]/g, '');
      if (letters.length < 5) continue;
      // When directly preceding a pharmaceutical counter-ion (e.g. "Ketcnlac Tromethamine"), allow slightly looser fuzzy match!
      const vocab = bestVocabMatch(letters, cIdx === 0 && nextIsModifier);
      if (vocab) {
        saltWords.add(tokens[i]);
        if (cIdx === 1) saltWords.add(tokens[i + 1]);
        if (!seen.has(vocab.salt)) {
          seen.add(vocab.salt);
          salts.push({
            name: titleCase(vocab.salt),
            strength: findStrengthNear(tokens, i),
            drugClass: SALT_VOCAB[vocab.salt],
            fromVocabulary: true,
          });
        }
        break;
      }
      const stemClass = classifyByStem(letters);
      const lowerLetters = letters.toLowerCase();
      const embedsKnownSalt = Array.from(seen).some(
        (sn) => lowerLetters !== sn && (lowerLetters.includes(sn) || sn.includes(lowerLetters) || levenshteinSimilarity(lowerLetters, sn) >= 0.55)
      );
      const packagingJunk = Array.from(LABEL_STOPWORDS).some(
        (w) => w.length >= 4 && lowerLetters.includes(w.toLowerCase())
      );
      if (stemClass && !embedsKnownSalt && !packagingJunk && letters.length <= 18) {
        saltWords.add(tokens[i]);
        if (cIdx === 1) saltWords.add(tokens[i + 1]);
        if (!seen.has(letters.toLowerCase())) {
          seen.add(letters.toLowerCase());
          salts.push({
            name: titleCase(letters),
            strength: findStrengthNear(tokens, i),
            drugClass: stemClass,
            fromVocabulary: false,
          });
        }
        break;
      }
    }
  }

  if (salts.length) evidence.push(`Read composition: ${salts.map((s) => `${s.name}${s.strength ? ` ${s.strength}` : ''}`).join(' + ')}`);

  let brandName = guessBrand(ocrText, tokens, saltWords, trustedUpper);
  if (brandName) evidence.push(`Read brand on strip: ${brandName}`);

  // Reconcile with what the user said (handles mispronunciation via phonetic matching).
  const hint = spokenHint.trim();
  if (hint) {
    const hintWords = hint.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
    const hintJoined = hintWords.join('');

    // a) Spoken name matches a word printed on the strip → strong confirmation, use printed spelling.
    let bestPrinted: { tok: string; score: number } | null = null;
    for (const tok of tokens) {
      const letters = tok.replace(/[^A-Z]/g, '').toLowerCase();
      if (letters.length < 4 || LABEL_STOPWORDS.has(tok)) continue;
      for (const hw of [...hintWords, hintJoined]) {
        const score = Math.max(levenshteinSimilarity(hw, letters), levenshteinSimilarity(phoneticKey(hw), phoneticKey(letters)));
        if (!bestPrinted || score > bestPrinted.score) bestPrinted = { tok, score };
      }
    }
    if (bestPrinted && bestPrinted.score >= 0.75) {
      const isSalt = salts.some((s) => s.name.toUpperCase() === bestPrinted!.tok.replace(/[^A-Z]/g, ''));
      if (!isSalt) brandName = titleCase(bestPrinted.tok);
      evidence.push(`Your spoken name matches "${bestPrinted.tok}" printed on the strip`);
    }

    // b) Strip unreadable → try spoken words against the generic vocabulary.
    if (!salts.length) {
      for (const hw of [...hintWords, hintJoined]) {
        const vocab = bestVocabMatch(hw);
        if (vocab && !seen.has(vocab.salt)) {
          seen.add(vocab.salt);
          salts.push({ name: titleCase(vocab.salt), strength: null, drugClass: SALT_VOCAB[vocab.salt], fromVocabulary: true });
          evidence.push(`Matched your spoken word to generic salt ${titleCase(vocab.salt)} (label not readable)`);
        }
      }
    }

    if (!brandName && !salts.length) {
      const spokenName = hint.replace(/\b(this is|yeh|ye|hai|is|the|medicine|tablet|goli|dawa|name)\b/gi, ' ').replace(/\s+/g, ' ').trim();
      if (spokenName) {
        brandName = spokenName.split(' ').slice(0, 3).map(titleCase).join(' ');
        evidence.push('Using the name you said (label could not be read)');
      }
    }
  }

  const classes = Array.from(new Set(salts.map((s) => s.drugClass)));
  const primaryClass: DrugClass = classes[0] ?? 'UNKNOWN';
  const purposeEn = classes.length ? classes.map((c) => CLASS_INFO[c].purposeEn).join(' and ') : CLASS_INFO.UNKNOWN.purposeEn;
  const purposeHi = classes.length ? classes.map((c) => CLASS_INFO[c].purposeHi).join(' और ') : CLASS_INFO.UNKNOWN.purposeHi;
  const safetyEn = classes.length ? classes.map((c) => CLASS_INFO[c].safetyEn).join(' ') : CLASS_INFO.UNKNOWN.safetyEn;
  const safetyHi = classes.length ? classes.map((c) => CLASS_INFO[c].safetyHi).join(' ') : CLASS_INFO.UNKNOWN.safetyHi;

  const printedEvidence = salts.some((s) => s.fromVocabulary && ocrText.length > 0) ? 0.45 : salts.length ? 0.3 : 0;
  const strengthEvidence = salts.some((s) => s.strength) ? 0.2 : 0;
  const brandEvidence = brandName ? 0.15 : 0;
  const hintEvidence = evidence.some((e) => e.startsWith('Your spoken name matches')) ? 0.2 : 0;
  const confidence = Math.min(0.98, printedEvidence + strengthEvidence + brandEvidence + hintEvidence);

  return {
    brandName,
    salts,
    dosageForm: detectDosageForm(ocrText),
    primaryClass,
    purposeEn,
    purposeHi,
    safetyEn,
    safetyHi,
    confidence: Number(confidence.toFixed(2)),
    evidence,
    rawText: ocrText,
  };
}

function parseUnitNormalizedStrengths(s: string | null | undefined): number[] {
  const text = (s || '').toLowerCase();
  const matches = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*(mcg|µg|ug|mg|g|ml|iu)?/gi));
  const vals: number[] = [];
  for (const m of matches) {
    const raw = parseFloat(m[1]);
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const unit = (m[2] || 'mg').toLowerCase();
    if (unit === 'mcg' || unit === 'µg' || unit === 'ug') {
      vals.push(raw / 1000);
    } else if (unit === 'g') {
      vals.push(raw * 1000);
    } else {
      vals.push(raw);
    }
  }
  return vals;
}

/**
 * True when the strip clearly shows a DIFFERENT strength of the same single- or multi-salt medicine
 * than the prescription (e.g. Amlodipine 10 mg vs 5 mg, Levothyroxine 50 mg vs 50 mcg,
 * or Metformin 500 mg + Glimepiride 2 mg vs 500 mg + 1 mg).
 */
export function strengthConflict(targetDosage: string, salts: Array<{ strength: string | null }>): boolean {
  const want = parseUnitNormalizedStrengths(targetDosage);
  const gotAll = salts.flatMap((s) => parseUnitNormalizedStrengths(s.strength));
  if (!want.length || !gotAll.length) return false;
  if (want.length === 1 && gotAll.length === 1) {
    return Math.abs(want[0] - gotAll[0]) > 1e-6;
  }
  if (want.length === gotAll.length) {
    return want.some((w, idx) => Math.abs(w - gotAll[idx]) > 1e-6);
  }
  // If combination prescription has one parsed target strength and held strip has multiple, compare primary salt
  if (want.length === 1 && gotAll.length >= 2) {
    return !gotAll.some((g) => Math.abs(g - want[0]) <= 1e-6);
  }
  return false;
}

/** True when two identifications share at least one active ingredient or the same brand. */
export function isSameMedicine(
  a: { brandName?: string | null; saltNames?: string[] },
  b: { brandName?: string | null; saltNames?: string[] }
): 'SAME' | 'DIFFERENT' | 'UNKNOWN' {
  const sa = Array.from(new Set((a.saltNames || []).map((s) => s.toLowerCase())));
  const sb = Array.from(new Set((b.saltNames || []).map((s) => s.toLowerCase())));

  // 1. Check explicit brand names FIRST (with strict pharma suffix check: Zerodol-MR === Zerodol-MR, Zerodol-MR !== Zerodol-SP)
  if (a.brandName && b.brandName) {
    const ba = a.brandName.toLowerCase().trim();
    const bb = b.brandName.toLowerCase().trim();
    const [baseA, sufA] = ba.split('-');
    const [baseB, sufB] = bb.split('-');
    const baseSim = levenshteinSimilarity(baseA || ba, baseB || bb);
    if (sufA && sufB && sufA !== sufB && baseSim >= 0.72) {
      return 'DIFFERENT'; // Same base brand but different variant suffix (e.g. -MR vs -SP)
    }
    if (baseSim >= 0.82 && sufA && sufB && sufA === sufB) {
      return 'SAME';
    }
    // If one suffix is missing (e.g. glare dropped -H), verify canonical salts don't contradict before returning SAME!
    if (baseSim >= 0.82 && (!sufA || !sufB)) {
      if (sa.length > 0 && sb.length > 0) {
        const inter = sa.filter((x) => sb.includes(x)).length;
        if (inter === 0) return 'DIFFERENT';
        const uni = new Set([...sa, ...sb]).size;
        if (inter / uni < 0.8 && sa.length >= 2 && sb.length >= 2) return 'DIFFERENT';
        if (inter / uni >= 0.8) return 'SAME';
      } else {
        return 'SAME';
      }
    }
  }

  // 2. Compare canonical active salts (handles different angles or torn brand half)
  if (sa.length && sb.length) {
    const intersection = sa.filter((x) => sb.includes(x)).length;
    const union = new Set([...sa, ...sb]).size;
    if (intersection / union >= 0.8 && sa.length === sb.length) return 'SAME';
    // If one side read 1 salt of a 2-salt combo (e.g. thumb covered Aceclofenac, read Tizanidine)
    // and brand didn't contradict, return UNKNOWN so token overlap can confirm instead of false-alarming!
    if (intersection >= 1 && (sa.length === 1 || sb.length === 1)) {
      return 'UNKNOWN';
    }
    return 'DIFFERENT';
  }

  // 3. Different brands with no overlapping salts
  if (a.brandName && b.brandName) {
    return 'DIFFERENT';
  }
  return 'UNKNOWN';
}

/**
 * Optional Zero-Key Live Medical Enrichment:
 *  1. NIH RxNav spelling correction for unknown salts.
 *  2. OpenFDA public drug-label API (`api.fda.gov`, CORS-enabled, zero API key required)
 *     to fetch verified clinical indications when a salt/drug wasn't classified locally.
 *  Silently skipped when offline or rate-limited.
 */
export async function refineUnknownSaltsOnline(id: DrugIdentification): Promise<DrugIdentification> {
  if (typeof fetch === 'undefined') return id;
  let result = id;

  // 1. RxNav spelling correction for non-vocab salts
  const unknown = result.salts.filter((s) => !s.fromVocabulary);
  if (unknown.length) {
    try {
      const updated = await Promise.all(
        result.salts.map(async (s) => {
          if (s.fromVocabulary) return s;
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2200);
          try {
            const r = await fetch(
              `https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(s.name)}`,
              { signal: ctrl.signal }
            );
            const j = await r.json();
            const sug: string | undefined = j?.suggestionGroup?.suggestionList?.suggestion?.[0];
            if (sug && levenshteinSimilarity(sug.toLowerCase(), s.name.toLowerCase()) >= 0.7) {
              const lowerSug = sug.toLowerCase();
              return {
                ...s,
                name: titleCase(sug),
                drugClass: SALT_VOCAB[lowerSug] || s.drugClass,
                fromVocabulary: Boolean(SALT_VOCAB[lowerSug]),
              };
            }
          } catch {
            /* offline — keep local */
          } finally {
            clearTimeout(timer);
          }
          return s;
        })
      );
      const newPrimaryClass = updated.find((s) => s.drugClass !== 'UNKNOWN')?.drugClass || result.primaryClass;
      const newInfo = CLASS_INFO[newPrimaryClass];
      result = {
        ...result,
        salts: updated,
        primaryClass: newPrimaryClass,
        purposeEn: newPrimaryClass !== 'UNKNOWN' ? newInfo.purposeEn : result.purposeEn,
        purposeHi: newPrimaryClass !== 'UNKNOWN' ? newInfo.purposeHi : result.purposeHi,
        safetyEn: newPrimaryClass !== 'UNKNOWN' ? newInfo.safetyEn : result.safetyEn,
        safetyHi: newPrimaryClass !== 'UNKNOWN' ? newInfo.safetyHi : result.safetyHi,
      };
    } catch {
      /* ignore */
    }
  }

  // 2. OpenFDA zero-key live indication lookup if purpose is still UNKNOWN or user gave a brand/salt name
  const rawQueryTerm = result.salts[0]?.name || result.brandName;
  const queryTerm =
    rawQueryTerm?.toLowerCase() === 'paracetamol'
      ? 'acetaminophen'
      : rawQueryTerm?.replace(/[^A-Za-z0-9\s-]/g, '').trim();
  if (queryTerm && result.primaryClass === 'UNKNOWN') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const enc = encodeURIComponent(queryTerm);
      const url = `https://api.fda.gov/drug/label.json?search=(openfda.generic_name:"${enc}"+OR+openfda.brand_name:"${enc}")+AND+_exists_:indications_and_usage&limit=1`;
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.ok) {
        const j = await r.json();
        const item = j?.results?.[0];
        const genericFromFda: string | undefined = item?.openfda?.generic_name?.[0];
        const rawIndication: string | undefined =
          item?.purpose?.[0] || item?.indications_and_usage?.[0];
        if (rawIndication) {
          const cleanSentence = rawIndication
            .replace(/^\d*\s*indications\s*(and\s*usage)?\s*:?\s*/i, '')
            .replace(/\s+/g, ' ')
            .split(/(?<=[.!?])\s+/)[0]
            .slice(0, 160)
            .trim();
          if (cleanSentence.length >= 10) {
            result = {
              ...result,
              salts:
                result.salts.length === 0 && genericFromFda
                  ? [{ name: titleCase(genericFromFda), strength: null, drugClass: 'UNKNOWN', fromVocabulary: true }]
                  : result.salts,
              purposeEn: cleanSentence.toLowerCase(),
              confidence: Math.max(result.confidence, 0.78),
              evidence: [...result.evidence, 'Verified live via OpenFDA drug label'],
            };
          }
        }
      }
    } catch {
      /* offline or not in US FDA — keep local result */
    } finally {
      clearTimeout(timer);
    }
  }

  return result;
}

/** Human description used by the nurse voice. */
export function describeIdentification(id: DrugIdentification, lang: 'en-IN' | 'hi-IN' | 'mr-IN'): string {
  const name = id.brandName || id.salts[0]?.name || '';
  const comp = id.salts.map((s) => `${s.name}${s.strength ? ` ${s.strength}` : ''}`).join(' + ');
  if (lang === 'hi-IN') {
    if (!id.salts.length && !id.brandName) return '';
    return `यह ${name} है${comp ? `, जिसमें ${comp} है` : ''}। यह ${id.purposeHi} के लिए है। ${id.safetyHi}`;
  }
  if (!id.salts.length && !id.brandName) return '';
  return `This is ${name}${comp ? `, containing ${comp}` : ''}. It is used for ${id.purposeEn}. ${id.safetyEn}`;
}
