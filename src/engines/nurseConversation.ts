import { SupportedLanguage } from './voiceEngine';

/**
 * Detects whether the user spoke in Hindi/Hinglish, Marathi, or English so our Home Nurse
 * switches languages automatically mid-conversation!
 */
export function detectActiveNurseLanguage(
  transcript: string,
  currentLang: SupportedLanguage
): SupportedLanguage {
  const text = transcript.trim();
  const lower = text.toLowerCase();
  if (!text) return currentLang;

  // Explicit Marathi markers
  if (
    /(आहे|घेतली|घ्यायची|मला|तुम्ही|आजोबा|आजी|माझं|नाव)/.test(text) ||
    /\b(maza|mazha|ahe|aahe|ghetli|ghyaychi|duparchi|sakalchi|mala|tumhi|kuthli|konti|barobar|nako|aajoba|aaji)\b/i.test(
      lower
    )
  ) {
    return 'mr-IN';
  }

  // Explicit Hindi / Hinglish markers
  if (
    /[\u0900-\u097F]/.test(text) ||
    /\b(mera|meri|naam|hain|hai|dawa|goli|dada|dadi|nana|nani|papa|mummy|chakkar|dard|haan|nahi|subah|dophar|raat|khana|baad|pehle|unhe|unko|lakwa|bukhar|takleef|hindi)\b/i.test(
      lower
    )
  ) {
    return 'hi-IN';
  }

  // Explicit English switch request
  if (/\b(speak english|in english|english please)\b/i.test(lower)) {
    return 'en-IN';
  }

  // Default to Hindi/Hinglish friendly if user has been speaking Hindi, else English
  return currentLang;
}

/**
 * Generates warm, personal Home-Nurse responses in Hindi (hi-IN), Marathi (mr-IN), or English (en-IN).
 * Always remembers the caregiver's name, the elder's relation/name, and their conditions.
 */
export function nurseSay(
  lang: SupportedLanguage,
  key:
    | 'WELCOME_Q1'
    | 'ASK_CONDITION'
    | 'ASK_CONTACT'
    | 'ASK_SCAN_STRIP'
    | 'ASK_TIME'
    | 'ASK_MORE'
    | 'PATIENT_READY'
    | 'REMINDER',
  vars: {
    caregiverName?: string;
    patientRelation?: string;
    conditions?: string;
    medName?: string;
    medSalt?: string;
    medColor?: string;
    medPurpose?: string;
    medWarning?: string;
    medTime?: string;
  } = {}
): string {
  const cg = vars.caregiverName || 'ji';
  const pt = vars.patientRelation || 'Grandfather';

  if (lang === 'hi-IN') {
    switch (key) {
      case 'WELCOME_Q1':
        return 'नमस्ते! दृष्टि-दवा में आपका स्वागत है। मैं आपकी होम नर्स हूँ। बस बोलिए—आपका नाम क्या है और आप यह दवा किसके लिए सेट कर रहे हैं, जैसे दादाजी या पापा?';
      case 'ASK_CONDITION':
        return `नमस्ते ${cg}! मैं आपके ${pt} की दवा का पूरा ध्यान रखूँगी। बताइए उन्हें कौन-कौन सी बीमारी या तकलीफ़ है—जैसे पैरालिसिस, हार्ट स्ट्रोक, बीपी, शुगर या दर्द?`;
      case 'ASK_CONTACT':
        return `ठीक है ${cg}, मैंने ${vars.conditions || 'उनकी बीमारी'} नोट कर ली है। अब अपना फ़ोन नंबर और जीमेल बताइए ताकि दवा छूटने या चक्कर आने पर मैं तुरंत आपको अलर्ट भेज सकूँ।`;
      case 'ASK_SCAN_STRIP':
        return `धन्यवाद ${cg}! अब कैमरा खुल रहा है। दवा का पत्ता कैमरे के सामने रखिए और उसका नाम बोलिए—भले ही उच्चारण थोड़ा ग़लत हो, मैं खुद पहचानकर बताऊँगी कि यह दवा किस काम आती है।`;
      case 'ASK_TIME':
        return vars.medPurpose
          ? `मैंने फ़ोटो ले ली है। यह ${vars.medName} (${vars.medSalt}) है, ${vars.medColor}। यह ${vars.medPurpose}। ध्यान दें: ${vars.medWarning} बताइए ${pt} को यह दवा किस समय देनी है, जैसे दोपहर 2 बजे या रात में खाने के बाद?`
          : `मैंने ${vars.medName} (${vars.medColor}) की फ़ोटो सेव कर ली है। ${pt} को यह दवा किस समय और कैसे देनी है?`;
      case 'ASK_MORE':
        return `${vars.medName} को ${vars.medTime} के लिए सेव कर लिया है। क्या एक और दवा जोड़नी है? "हाँ" बोलिए या "शुरू करो" बोलिए।`;
      case 'PATIENT_READY':
        return `सेटअप पूरा हो गया है ${cg}! अब मैं ${pt} के साथ हूँ। दवा का समय होते ही मैं खुद बोलूँगी और कैमरे से गोली चेक करूँगी।`;
      case 'REMINDER':
        return `नमस्ते ${pt}! ${vars.medTime} हो गए हैं, आपकी ${vars.medName} (${vars.medColor}) लेने का समय है। कृपया दवा का पत्ता कैमरे के सामने दिखाइए, मैं चेक करके बताती हूँ।`;
    }
  }

  if (lang === 'mr-IN') {
    switch (key) {
      case 'WELCOME_Q1':
        return 'नमस्कार! दृष्टी-दवा मध्ये स्वागत आहे. तुमचं नाव काय आहे आणि तुम्ही हे औषध कोणासाठी सेट करत आहात—आजोबा की बाबा?';
      case 'ASK_CONDITION':
        return `नमस्कार ${cg}! मी तुमच्या ${pt} ची काळजी घेईन. त्यांना कोणता त्रास आहे—पॅरॅलिसिस, हार्ट स्ट्रोक, बीपी की सांधेदुखी?`;
      case 'ASK_CONTACT':
        return `समजलं ${cg}. आता तुमचा फोन नंबर आणि जीमेल सांगा म्हणजे औषध चुकल्यास किंवा चक्कर आल्यास तुम्हाला लगेच अलर्ट येईल.`;
      case 'ASK_SCAN_STRIP':
        return `धन्यवाद ${cg}! आता कॅमेरा चालू होत आहे. औषधाचं पाकीट कॅमेऱ्यासमोर धरा आणि त्याचं नाव सांगा.`;
      case 'ASK_TIME':
        return `मी ${vars.medName} (${vars.medColor}) चा फोटो घेतला आहे. ही गोळी ${vars.medPurpose || 'उपचारासाठी'} आहे. ${pt} ना ही गोळी किती वाजता द्यायची?`;
      case 'ASK_MORE':
        return `${vars.medName} ${vars.medTime} साठी सेव्ह झाली आहे. अजून औषध जोडायचं असेल तर "हो" बोला, किंवा "सुरू करा" बोला.`;
      case 'PATIENT_READY':
        return `सेटअप पूर्ण झालं ${cg}! आता मी ${pt} ची काळजी घ्यायला तयार आहे.`;
      case 'REMINDER':
        return `नमस्कार ${pt}! ${vars.medTime} झाले आहेत, तुमची ${vars.medName} (${vars.medColor}) घेण्याची वेळ झाली आहे. कृपया औषधाचं पाकीट कॅमेऱ्यासमोर दाखवा.`;
    }
  }

  // Default warm English (en-IN)
  switch (key) {
    case 'WELCOME_Q1':
      return 'Namaste! Welcome to DrishtiDawa, your home nurse companion. Tell me your name, and who you are setting this up for—like your grandfather or father?';
    case 'ASK_CONDITION':
      return `Hi ${cg}! I will take good care of your ${pt}. What health conditions is your ${pt.toLowerCase()} managing—like paralysis, heart stroke, high BP, diabetes, or pain?`;
    case 'ASK_CONTACT':
      return `Got it, ${cg}—I have remembered ${vars.conditions || 'those health conditions'}. Please tell me your phone number and Gmail so I can alert you immediately if a dose is missed or if they feel unwell.`;
    case 'ASK_SCAN_STRIP':
      return `Thank you, ${cg}! Opening the camera now. Hold the medicine strip steady in front of the camera and say its name—even if you mispronounce it, I will verify what it is and what it is truly for.`;
    case 'ASK_TIME':
      return vars.medPurpose
        ? `I captured the screenshot and verified this is ${vars.medName} (${vars.medSalt}), ${vars.medColor}. It is for ${vars.medPurpose}. Safety note: ${vars.medWarning} What time should your ${pt.toLowerCase()} take it—like after lunch at 1:30 PM?`
        : `I captured the photo of ${vars.medName} (${vars.medColor}). What time should your ${pt.toLowerCase()} take it, and what should I tell them?`;
    case 'ASK_MORE':
      return `Saved ${vars.medName} for ${vars.medTime}. Say "Add another" to scan another medicine, or say "Start" to open your ${pt.toLowerCase()}'s companion screen.`;
    case 'PATIENT_READY':
      return `All set, ${cg}! I am now ready to care for your ${pt.toLowerCase()}. At medicine time, I will speak aloud and verify every tablet through the camera.`;
    case 'REMINDER':
      return `Namaste ${pt}! It is ${vars.medTime}, time for your ${vars.medName} (${vars.medColor}). Please hold the medicine strip up to the camera so I can verify it for you.`;
  }
}
