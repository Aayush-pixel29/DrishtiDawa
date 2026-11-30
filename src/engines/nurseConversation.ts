import { SupportedLanguage } from './voiceEngine';

/**
 * Detects whether the user spoke in Hindi/Hinglish, Marathi, or English so our Home Nurse
 * switches languages automatically mid-conversation.
 */
export function detectActiveNurseLanguage(
  transcript: string,
  currentLang: SupportedLanguage
): SupportedLanguage {
  const text = transcript.trim();
  const lower = text.toLowerCase();
  if (!text) return currentLang;

  if (/\b(speak english|in english|english please)\b/i.test(lower)) {
    return 'en-IN';
  }
  if (/\b(speak marathi|in marathi|marathi madhe)\b/i.test(lower)) {
    return 'mr-IN';
  }
  if (/\b(speak hindi|in hindi|hindi mein)\b/i.test(lower)) {
    return 'hi-IN';
  }

  const mrMatches =
    (text.match(/(आहे|घेतली|घ्यायची|मला|तुम्ही|आजोबा|आजी|माझं|नाव|गोळी|सकाळी|दुपारी|रात्री|नाही|होय|बरोबर|पुन्हा)/g) || []).length +
    (lower.match(/\b(maza|mazha|ahe|aahe|ghetli|ghyaychi|duparchi|sakalchi|mala|tumhi|kuthli|konti|barobar|nako|aajoba|aaji)\b/gi) || []).length;

  const hiMatches =
    (text.match(/(है|हैं|लिया|ली|मुझे|दवा|गोली|दादाजी|दादीजी|मेरा|मेरी|नाम|सुबह|दोपहर|रात|चक्कर|दर्द|नहीं|हाँ)/g) || []).length +
    (lower.match(/\b(mera|meri|naam|hain|dawa|goli|dada|dadi|nana|nani|chakkar|dard|haan|nahi|subah|dophar|raat|khana|baad|pehle|unhe|unko|lakwa|bukhar|takleef|dobara|galat|sahi)\b/gi) || []).length;

  if (mrMatches >= 1 && mrMatches >= hiMatches) return 'mr-IN';
  if (hiMatches >= 1 || /[\u0900-\u097F]/.test(text)) return 'hi-IN';

  // Switch back to en-IN on clear multi-word English sentences
  const enWords = (lower.match(/\b(this|that|please|take|check|medicine|tablet|strip|morning|afternoon|night|days|week|month|yes|correct|wrong|retry|confirm|my|name|number|email|phone|for|grandfather|grandmother|father|mother)\b/gi) || []).length;
  if (enWords >= 2 && currentLang !== 'en-IN') {
    return 'en-IN';
  }

  return currentLang;
}

export function nurseSay(
  lang: SupportedLanguage,
  key:
    | 'WELCOME_Q1'
    | 'ASK_CONDITION'
    | 'ASK_CONTACT'
    | 'ASK_SCAN_STRIP'
    | 'CONFIRM_PILL'
    | 'ASK_NICKNAME'
    | 'ASK_DURATION'
    | 'ASK_TIME'
    | 'ASK_MORE'
    | 'PATIENT_READY'
    | 'REMINDER'
    | 'WHICH_PILL'
    | 'LISTENING_READY',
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
    nickname?: string;
  } = {}
): string {
  const cg = vars.caregiverName || 'ji';
  const pt = vars.patientRelation || 'Grandfather';

  if (lang === 'hi-IN') {
    switch (key) {
      case 'WELCOME_Q1':
        return 'नमस्ते! दृष्टि-दवा में स्वागत है। आपका नाम क्या है और आप यह दवा किसके लिए सेट कर रहे हैं?';
      case 'ASK_CONDITION':
        return `नमस्ते ${cg}! आपके ${pt} को क्या तकलीफ़ है—जैसे पैरालिसिस, स्ट्रोक, बीपी या शुगर?`;
      case 'ASK_CONTACT':
        return `समझ गई ${cg}। व्हाट्सएप अलर्ट के लिए अपना 10 अंकों का मोबाइल नंबर बताइए।`;
      case 'ASK_SCAN_STRIP':
        return `कैमरा खुल गया है। दवा के पत्ते का लिखा हुआ हिस्सा बॉक्स में सीधा रखें—मैं खुद छोटे अक्षर पढ़कर बताऊँगी।`;
      case 'CONFIRM_PILL':
        return vars.medPurpose
          ? `मैंने पत्ता पढ़ा: यह ${vars.medName}${vars.medSalt ? ` (${vars.medSalt})` : ''} है, जो ${vars.medPurpose} के काम आती है। क्या यह सही है? "हाँ" बोलिए, दोबारा स्कैन के लिए "फिर से" बोलिए, या सही नाम बताइए।`
          : vars.medName && !/strip|medicine|not visible|नाम नहीं/i.test(vars.medName)
          ? `मैंने पत्ते पर ${vars.medName}${vars.medSalt ? ` (${vars.medSalt})` : ''} पढ़ा। क्या यह सही है? "हाँ" बोलिए, या दोबारा स्कैन करने के लिए "फिर से" बोलिए।`
          : `इस पत्ते पर दवा या कंपनी का नाम साफ़ नहीं दिख रहा है। कृपया पूरे पत्ते का साफ़ व्यू दिखाएं, HD Photo अपलोड करें, या दवा का नाम बोलें।`;
      case 'ASK_NICKNAME':
        return `बढ़िया! ${pt} आसानी से पहचान सकें, इसके लिए इसे क्या आसान नाम या पहचान दें—जैसे "खाने से पहले वाली लाल पट्टी"?`;
      case 'ASK_DURATION':
        return `डॉक्टर ने यह दवा कितने दिन खाने को बोली है—3 दिन, 1 हफ्ता, 10 दिन, या 1 महीना?`;
      case 'ASK_TIME':
        return `ठीक है (${vars.nickname || vars.medName})। ${pt} को यह दवा किस समय लेनी है—जैसे सुबह 9 बजे या दोपहर 2 बजे?`;
      case 'ASK_MORE':
        return `${vars.medName} (${vars.medTime}) सेव हो गई! एक और दवा जोड़ने के लिए "हाँ" बोलिए, या "शुरू करो" बोलिए।`;
      case 'PATIENT_READY':
        return `सेटअप पूरा हो गया ${cg}! अब मैं ${pt} के साथ हूँ। माइक चालू रहेगा—बोलिए "कौन सी गोली", "चेक करो", या "गोली ले ली"।`;
      case 'REMINDER':
        return `नमस्ते ${pt}! ${vars.medTime} बज गए हैं—आपकी ${vars.nickname ? `"${vars.nickname}" (${vars.medName})` : `${vars.medName} (${vars.medColor})`} लेने का समय है। पत्ता कैमरे के सामने दिखाइए, या बोलिए "कौन सी गोली"।`;
      case 'WHICH_PILL':
        return `अभी ${vars.medTime || 'यह समय'} की दवा है: ${vars.nickname ? `"${vars.nickname}"` : vars.medName || 'आपकी गोली'}${vars.medColor ? ` — ${vars.medColor}` : ''}। ${vars.medWarning || 'एक गोली पानी के साथ लीजिए।'} पत्ता दिखाकर "चेक" बोलिए।`;
      case 'LISTENING_READY':
        return `मैं सुन रही हूँ ${pt}। बोलिए "कौन सी गोली", "चेक", या "गोली ले ली"।`;
    }
  }

  if (lang === 'mr-IN') {
    switch (key) {
      case 'WELCOME_Q1':
        return 'नमस्कार! दृष्टी-दवा मध्ये स्वागत आहे. तुमचं नाव काय आणि हे औषध कोणासाठी सेट करत आहात?';
      case 'ASK_CONDITION':
        return `नमस्कार ${cg}! तुमच्या ${pt} ना कोणता त्रास आहे—पॅरॅलिसिस, स्ट्रोक की बीपी?`;
      case 'ASK_CONTACT':
        return `समजलं ${cg}. व्हॉट्सॲप अलर्टसाठी तुमचा १० अंकी मोबाईल नंबर सांगा.`;
      case 'ASK_SCAN_STRIP':
        return `कॅमेरा चालू आहे. औषधाच्या पाकिटाची अक्षरे बॉक्समध्ये सरळ धरा—मी स्वतः वाचून सांगते.`;
      case 'CONFIRM_PILL':
        return vars.medPurpose
          ? `मी वाचलं: हे ${vars.medName} आहे (${vars.medPurpose}). हे बरोबर आहे का? "हो" बोला, किंवा पुन्हा स्कॅन करण्यासाठी "पुन्हा" बोला.`
          : vars.medName && !/strip|medicine|not visible|नाम नहीं/i.test(vars.medName)
          ? `मी पाकिटावर ${vars.medName} वाचलं. हे बरोबर आहे का? "हो" बोला किंवा पुन्हा स्कॅन करा.`
          : `या पाकिटावर औषधाचे किंवा कंपनीचे नाव स्पष्ट दिसत नाही. कृपया पूर्ण पाकीट दाखवा, HD Photo अपलोड करा, किंवा नाव बोला.`;
      case 'ASK_NICKNAME':
        return `${pt} ना लक्षात राहण्यासाठी याला काय सोपं नाव द्यायचं—उदा. "जेवणाआधीची लाल पट्टी"?`;
      case 'ASK_DURATION':
        return `डॉक्टरांनी हे औषध किती दिवस घ्यायला सांगितलं आहे—३ दिवस, १ आठवडा, १० दिवस, की १ महिना?`;
      case 'ASK_TIME':
        return `ठीक आहे. ${pt} ना ही गोळी किती वाजता द्यायची?`;
      case 'ASK_MORE':
        return `${vars.medName} (${vars.medTime}) सेव्ह झाले! अजून जोडण्यासाठी "हो" बोला, किंवा "सुरू करा" बोला.`;
      case 'PATIENT_READY':
        return `सेटअप पूर्ण झालं ${cg}! आता मी ${pt} सोबत आहे. माइक चालू राहील—बोला "कोणती गोळी", "चेक", किंवा "गोळी घेतली".`;
      case 'REMINDER':
        return `नमस्कार ${pt}! ${vars.medTime} झाले आहेत—तुमची ${vars.nickname || vars.medName} (${vars.medColor}) घ्यायची वेळ झाली आहे. पाकीट दाखवा, किंवा बोला "कोणती गोळी".`;
      case 'WHICH_PILL':
        return `आता ${vars.medTime || 'ही वेळ'} ची गोळी: ${vars.nickname || vars.medName || 'तुमची गोळी'}${vars.medColor ? ` — ${vars.medColor}` : ''}. ${vars.medWarning || 'एका गोळी पाण्यासोबत घ्या.'} पाकीट दाखवून "चेक" बोला.`;
      case 'LISTENING_READY':
        return `मी ऐकत आहे ${pt}. बोला "कोणती गोळी", "चेक", किंवा "गोळी घेतली".`;
    }
  }

  switch (key) {
    case 'WELCOME_Q1':
      return 'Namaste! Welcome to DrishtiDawa. Tell me your name, and who you are setting this up for?';
    case 'ASK_CONDITION':
      return `Hi ${cg}! What health conditions is your ${pt.toLowerCase()} managing—like paralysis, stroke, BP, or diabetes?`;
    case 'ASK_CONTACT':
      return `Got it, ${cg}. Please say your 10-digit mobile number for WhatsApp alerts.`;
    case 'ASK_SCAN_STRIP':
      return `Camera is open. Hold the printed back of the strip steady ~20 cm from the camera—it will read the tiny print automatically.`;
    case 'CONFIRM_PILL':
      return vars.medPurpose
        ? `I read ${vars.medName}${vars.medSalt ? ` (${vars.medSalt})` : ''}, used for ${vars.medPurpose}. Is this correct? Say "Yes", say "Retry" to scan again, or say the right medicine name.`
        : vars.medName && !/strip|medicine|not visible/i.test(vars.medName)
        ? `I read ${vars.medName}${vars.medSalt ? ` (${vars.medSalt})` : ''} on the strip. Is this correct? Say "Yes", say "Retry" to scan again, or tell me its name.`
        : `I could not see the medicine or company name clearly on this strip. Please show the full package view, upload an HD photo, or tell me its name.`;
    case 'ASK_NICKNAME':
      return `Great! What simple nickname should I tell your ${pt.toLowerCase()}—like "before-lunch red strip" or "afternoon blue tablet"?`;
    case 'ASK_DURATION':
      return `How many days did the doctor prescribe this pill—3 days, 1 week, 10 days, or 1 month?`;
    case 'ASK_TIME':
      return `Got it (${vars.nickname || vars.medName}). What time should your ${pt.toLowerCase()} take it—like 9 AM or 2 PM?`;
    case 'ASK_MORE':
      return `Saved ${vars.medName} for ${vars.medTime}. Say "Add another" for one more pill, or say "Start" for ${pt.toLowerCase()}'s screen.`;
    case 'PATIENT_READY':
      return `All set, ${cg}! I am with your ${pt.toLowerCase()} now. The mic stays on — they can say "which pill", "check", or "I took it".`;
    case 'REMINDER':
      return `Namaste ${pt}! It is ${vars.medTime}, time for your ${vars.nickname ? `"${vars.nickname}" (${vars.medName})` : `${vars.medName} (${vars.medColor})`}. Hold the strip up, or say "which pill".`;
    case 'WHICH_PILL':
      return `The dose due now is ${vars.nickname ? `"${vars.nickname}"` : vars.medName || 'your tablet'}${vars.medColor ? ` — the ${vars.medColor}` : ''} at ${vars.medTime || 'this time'}. ${vars.medWarning || 'Take one tablet with water.'} Hold that strip up and say "Check".`;
    case 'LISTENING_READY':
      return `I am listening, ${pt}. Say "which pill", "check", or "I took it".`;
  }
}
