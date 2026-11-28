import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Eye,
  Mic,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  Camera,
  MessageSquare,
  Mail,
  ExternalLink,
  RotateCcw,
  Clock,
  HeartPulse,
  UserCheck,
  Sparkles,
  Keyboard,
  Send,
  ScanLine,
} from 'lucide-react';
import { PrescriptionItem } from './data/prescriptions';
import {
  voiceEngine,
  SupportedLanguage,
  VoiceRecognitionEventPayload,
} from './engines/voiceEngine';
import { parsePatientUtterance } from './engines/phoneticMatcher';
import {
  warmUpOcr,
  captureSharpestFrame,
  readLabel,
  brightnessScore,
} from './engines/ocrEngine';
import {
  identifyFromLabel,
  refineUnknownSaltsOnline,
  describeIdentification,
} from './engines/drugIntelligence';
import {
  VOCAB_IDENTITY,
  VOCAB_CONDITIONS,
  VOCAB_CONTACT,
} from './engines/medicalVocabulary';
import { verifyHeldStripAgainstTarget } from './engines/wrongPillVerifier';
import { renderSampleTabletopToCanvas } from './engines/visionScanner';
import { startMedicineScheduler } from './engines/scheduler';
import {
  parseCaregiverTeachSpeech,
  extractVisualSignatureFromCanvas,
  buildTaughtPrescriptionItem,
} from './engines/caregiverTeachEngine';
import {
  CaregiverProfile,
  parseCaregiverIdentitySpeech,
  parsePatientConditionSpeech,
  parseContactSpeech,
  parseMedicineScheduleSpeech,
} from './engines/voiceSetupParser';
import {
  detectActiveNurseLanguage,
  nurseSay,
} from './engines/nurseConversation';
import {
  buildExternalCaregiverLinks,
  passesZeroGuessSafety,
  WhatsAppAlertMessage,
} from './engines/stateMachine';

type AppStage =
  | 'WELCOME'
  | 'SETUP_WHO'
  | 'SETUP_CONDITION'
  | 'SETUP_CONTACT'
  | 'SCAN_SHOW_STRIP'
  | 'SCAN_ASK_TIME'
  | 'SCAN_ASK_MORE'
  | 'PATIENT_HOME';

const STORAGE_PROFILE = 'drishti_profile_v5';
const STORAGE_MEDS = 'drishti_meds_v5';

export default function App() {
  const [stage, setStage] = useState<AppStage>('WELCOME');
  const [nurseLang, setNurseLang] = useState<SupportedLanguage>('en-IN');
  const [voiceState, setVoiceState] = useState<'IDLE' | 'LISTENING' | 'SPEAKING'>('IDLE');
  const [liveCaption, setLiveCaption] = useState<string>('');
  const [aiMessage, setAiMessage] = useState<string>(
    'Tap once to wake your home nurse. Speak in Hindi, English, or Marathi—no typing needed.'
  );
  const [statusBannerTone, setStatusBannerTone] = useState<'DEFAULT' | 'VERIFY' | 'SUCCESS' | 'ALERT'>('DEFAULT');

  // 5% Fallback Type Mode
  const [showTypeInput, setShowTypeInput] = useState<boolean>(false);
  const [typedText, setTypedText] = useState<string>('');

  const [profile, setProfile] = useState<CaregiverProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PROFILE);
      if (saved) return JSON.parse(saved) as CaregiverProfile;
    } catch {
      // ignore
    }
    return {
      caregiverName: '',
      caregiverRelation: '',
      patientRelation: 'Grandfather',
      patientCondition: '',
      caregiverPhone: '',
      caregiverEmail: '',
    };
  });

  // Start clean (no hardcoded pills) — populated purely from real camera scans!
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MEDS);
      if (saved) return JSON.parse(saved) as PrescriptionItem[];
    } catch {
      // ignore
    }
    return [];
  });

  const [pendingMedDraft, setPendingMedDraft] = useState<PrescriptionItem | null>(null);
  const [ocrEvidenceNote, setOcrEvidenceNote] = useState<string>('');
  const [activeMedId, setActiveMedId] = useState<string>(() => prescriptions[0]?.id || '');
  const [alerts, setAlerts] = useState<WhatsAppAlertMessage[]>([]);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [lastConfidence, setLastConfidence] = useState<number>(0.94);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stageRef = useRef<AppStage>(stage);
  const langRef = useRef<SupportedLanguage>(nurseLang);
  const profileRef = useRef<CaregiverProfile>(profile);
  const pendingMedRef = useRef<PrescriptionItem | null>(pendingMedDraft);
  const prescriptionsRef = useRef<PrescriptionItem[]>(prescriptions);
  const activeMedIdRef = useRef<string>(activeMedId);
  const pendingConfirmRef = useRef<{ medId: string } | null>(null);
  const simNoisyRef = useRef<boolean>(false);
  const [simNoisy, setSimNoisy] = useState<boolean>(false);
  const [sampleDataUrl, setSampleDataUrl] = useState<string>('');

  // Pre-warm Tesseract.js v7 worker once in background so first scan is fast!
  useEffect(() => {
    void warmUpOcr().catch(() => {});
  }, []);

  // Update contextual speech vocabulary whenever stage changes
  useEffect(() => {
    stageRef.current = stage;
    if (stage === 'SETUP_WHO') voiceEngine.setExpectedVocabulary(VOCAB_IDENTITY);
    else if (stage === 'SETUP_CONDITION') voiceEngine.setExpectedVocabulary(VOCAB_CONDITIONS);
    else if (stage === 'SETUP_CONTACT') voiceEngine.setExpectedVocabulary(VOCAB_CONTACT);
    else voiceEngine.setExpectedVocabulary([]);
  }, [stage]);

  useEffect(() => {
    langRef.current = nurseLang;
    voiceEngine.setLanguage(nurseLang);
  }, [nurseLang]);

  useEffect(() => {
    profileRef.current = profile;
    try {
      localStorage.setItem(STORAGE_PROFILE, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }, [profile]);

  useEffect(() => {
    pendingMedRef.current = pendingMedDraft;
  }, [pendingMedDraft]);

  useEffect(() => {
    prescriptionsRef.current = prescriptions;
    try {
      localStorage.setItem(STORAGE_MEDS, JSON.stringify(prescriptions));
    } catch {
      // ignore
    }
  }, [prescriptions]);

  useEffect(() => {
    activeMedIdRef.current = activeMedId;
  }, [activeMedId]);

  const activeMed = prescriptions.find((p) => p.id === activeMedId) || prescriptions[0] || null;

  // Callback ref: immediately attaches live camera stream whenever <video> mounts on any stage (fixes freeze/stick on iOS & mobile!)
  const bindVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current) {
      if (el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
      }
      el.play().catch(() => {});
    }
  }, []);

  // Auto-open rear camera (720p ideal for crisp text without lagging mobile GPUs)
  const ensureCameraOpen = useCallback(async () => {
    if (streamRef.current) {
      const liveTrack = streamRef.current.getVideoTracks()[0];
      if (liveTrack && liveTrack.readyState === 'live') {
        if (videoRef.current) {
          if (videoRef.current.srcObject !== streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
          }
          videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
        return;
      }
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 960 },
          height: { ideal: 540 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraReady(true);
      setCameraError('');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraReady(false);
      setCameraError('Camera unavailable — allow camera permission');
      if (canvasRef.current) {
        renderSampleTabletopToCanvas(canvasRef.current, false, 'BLUE_LEFT_2PM');
        try {
          setSampleDataUrl(canvasRef.current.toDataURL('image/png'));
        } catch {
          // ignore
        }
      }
    }
  }, []);

  useEffect(() => {
    if (
      stage === 'SCAN_SHOW_STRIP' ||
      stage === 'SCAN_ASK_TIME' ||
      stage === 'SCAN_ASK_MORE' ||
      stage === 'PATIENT_HOME'
    ) {
      void ensureCameraOpen();
    }
  }, [stage, ensureCameraOpen]);

  // Captures the sharpest frame from a 4-frame burst for crisp small-print OCR
  const grabBestFrame = useCallback(async (): Promise<{
    canvas: HTMLCanvasElement;
    brightness: number;
  } | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    if (videoRef.current && videoRef.current.readyState >= 2) {
      const { brightness } = await captureSharpestFrame(videoRef.current, canvas, 4, 100);
      return { canvas, brightness };
    }

    renderSampleTabletopToCanvas(canvas, false, 'BLUE_LEFT_2PM');
    return { canvas, brightness: brightnessScore(canvas, canvas.width, canvas.height) };
  }, []);

  const say = useCallback(
    async (text: string, langOverride?: SupportedLanguage, keepListening = true) => {
      const activeLang = langOverride || langRef.current;
      setAiMessage(text);
      await voiceEngine.speakAndListen(text, activeLang, keepListening);
    },
    []
  );

  const dispatchCaregiverAlert = useCallback(
    (severity: WhatsAppAlertMessage['severity'], title: string, body: string, quote?: string) => {
      const p = profileRef.current;
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const links = buildExternalCaregiverLinks(
        p.caregiverPhone || '919876543210',
        p.caregiverEmail || 'caregiver@gmail.com',
        title,
        body
      );
      setAlerts((prev) => [
        {
          id: `al-${Date.now()}`,
          timestamp: now,
          severity,
          title,
          body,
          patientQuote: quote,
          ...links,
        },
        ...prev,
      ]);
    },
    []
  );

  // Camera-First Generic Medicine Enrollment (works with ANY strip, even with zero spoken hint!)
  const runCameraFirstEnrollScan = useCallback(
    async (spokenHint = '') => {
      const frame = await grabBestFrame();
      if (!frame) return;

      setIsScanning(true);
      setOcrEvidenceNote('Reading small print on strip…');
      const [ocrRes, visual] = await Promise.all([
        readLabel(frame.canvas, frame.brightness),
        Promise.resolve(extractVisualSignatureFromCanvas(frame.canvas)),
      ]);

      let id = identifyFromLabel(ocrRes.text, spokenHint);
      id = await refineUnknownSaltsOnline(id);

      const fallbackParsed = spokenHint ? parseCaregiverTeachSpeech(spokenHint) : null;
      const resolvedName =
        id.brandName ||
        id.salts[0]?.name ||
        fallbackParsed?.name ||
        'Scanned Medicine';
      const resolvedDosage =
        id.salts[0]?.strength || fallbackParsed?.dosage || '';
      const resolvedSalts = id.salts
        .map((s) => `${s.name}${s.strength ? ` ${s.strength}` : ''}`)
        .join(' + ');

      const draft = buildTaughtPrescriptionItem(
        {
          name: resolvedName,
          dosage: resolvedDosage,
          purpose: id.purposeEn,
          slot: 'Afternoon',
          scheduledTime: '2:00 PM',
          doseInstruction: id.dosageForm ? `1 ${id.dosageForm.toLowerCase()}` : '1 tablet with water',
          aliases: [
            resolvedName.toLowerCase(),
            ...id.salts.map((s) => s.name.toLowerCase()),
            visual.stripColor,
          ],
        },
        visual,
        `${ocrRes.text} ${id.salts.map((s) => s.name).join(' ')}`
      );

      setPendingMedDraft(draft);
      setOcrEvidenceNote(id.evidence[0] || `Captured ${visual.visualSignature.dominantColorLabel}`);
      setIsScanning(false);
      setStage('SCAN_ASK_TIME');
      setLiveCaption('');

      const lang = langRef.current;
      const p = profileRef.current;
      await say(
        nurseSay(lang, 'ASK_TIME', {
          patientRelation: p.patientRelation,
          medName: `${resolvedName}${resolvedDosage ? ` ${resolvedDosage}` : ''}`,
          medSalt: resolvedSalts || undefined,
          medColor: visual.visualSignature.dominantColorLabel,
          medPurpose: id.salts.length ? (lang === 'hi-IN' ? id.purposeHi : id.purposeEn) : undefined,
          medWarning: id.salts.length ? (lang === 'hi-IN' ? id.safetyHi : id.safetyEn) : undefined,
        }),
        lang
      );
    },
    [grabBestFrame, say]
  );

  // Verify medicine held in front of Elder's camera OR explain ANY unknown strip!
  const verifyMedicineInCamera = useCallback(
    async (explainAnyUnknown = false) => {
      const meds = prescriptionsRef.current;
      const target = meds.find((m) => m.id === activeMedIdRef.current) || meds[0] || null;
      const frame = await grabBestFrame();
      if (!frame) return;

      setIsScanning(true);
      setStatusBannerTone('VERIFY');
      const lang = langRef.current;

      // If no scheduled medicine yet OR user explicitly asked "What is this medicine?"
      if (explainAnyUnknown || !target) {
        const ocrRes = await readLabel(frame.canvas, frame.brightness);
        let id = identifyFromLabel(ocrRes.text);
        id = await refineUnknownSaltsOnline(id);
        setIsScanning(false);
        setLastConfidence(id.confidence);

        const desc = describeIdentification(id, lang);
        if (!desc) {
          setStatusBannerTone('ALERT');
          await say(
            lang === 'hi-IN'
              ? 'पत्ते के पीछे के छोटे अक्षर साफ़ नहीं दिख रहे। कृपया रोशनी में थोड़ा पास और सीधा रखकर दोबारा "चेक" बोलें।'
              : 'I could not read the tiny print clearly. Please turn the printed side toward the camera under good light and say Check again.',
            lang
          );
          return;
        }
        setStatusBannerTone('SUCCESS');
        await say(desc, lang);
        return;
      }

      const verdict = await verifyHeldStripAgainstTarget(frame.canvas, target, meds, lang);
      setIsScanning(false);
      setLastConfidence(verdict.confidence);

      if (!verdict.passedClarityCheck) {
        setStatusBannerTone('ALERT');
        await say(verdict.verdictSpeech, lang);
        return;
      }

      if (verdict.isWrongMedicine) {
        setStatusBannerTone('ALERT');
        voiceEngine.playChime(true);
        dispatchCaregiverAlert(
          'WARNING',
          `🛑 Wrong Pill Prevented!`,
          `${profileRef.current.patientRelation} held up ${verdict.detectedColorLabel} instead of scheduled ${target.name} ${target.dosage} (${target.stripLabel}).`
        );
        await say(verdict.verdictSpeech, lang);
        return;
      }

      if (!passesZeroGuessSafety(verdict.confidence)) {
        // Zero-guess: below 0.70 we never confirm. Ask a binary Yes/No and wait.
        pendingConfirmRef.current = { medId: target.id };
        setStatusBannerTone('ALERT');
        await say(verdict.verdictSpeech, lang);
        return;
      }
      pendingConfirmRef.current = null;
      setStatusBannerTone('SUCCESS');
      await say(verdict.verdictSpeech, lang);
    },
    [dispatchCaregiverAlert, grabBestFrame, say]
  );

  const triggerScheduledReminder = useCallback(async (medId?: string) => {
    const p = profileRef.current;
    const meds = prescriptionsRef.current;
    const med =
      (medId ? meds.find((m) => m.id === medId) : undefined) ||
      meds.find((m) => m.status === 'PENDING') ||
      meds[0];
    if (!med) {
      setStage('SCAN_SHOW_STRIP');
      await say(nurseSay(langRef.current, 'ASK_SCAN_STRIP', { caregiverName: p.caregiverName, patientRelation: p.patientRelation }));
      return;
    }

    setActiveMedId(med.id);
    setStatusBannerTone('VERIFY');
    voiceEngine.playChime(false);

    const lang = langRef.current;
    const msg = nurseSay(lang, 'REMINDER', {
      patientRelation: p.patientRelation || 'Grandfather',
      medName: `${med.name} ${med.dosage}`,
      medColor: med.stripLabel,
      medTime: med.scheduledTime,
    });
    await say(msg, lang, true);
  }, [say]);

  // ==================== TRILINGUAL HOME NURSE CONVERSATION BRAIN ====================
  const processUserUtterance = useCallback(
    async (rawText: string, confidence = 0.94) => {
      const text = rawText.trim();
      if (!text) return;

      const detectedLang = detectActiveNurseLanguage(text, langRef.current);
      if (detectedLang !== langRef.current) {
        setNurseLang(detectedLang);
        langRef.current = detectedLang;
      }

      setLastConfidence(confidence);
      const currentStage = stageRef.current;
      const p = profileRef.current;

      if (currentStage === 'SETUP_WHO') {
        const parsed = parseCaregiverIdentitySpeech(text);
        setProfile((prev) => ({
          ...prev,
          caregiverName: parsed.caregiverName,
          caregiverRelation: parsed.caregiverRelation,
          patientRelation: parsed.patientRelation,
        }));
        setStage('SETUP_CONDITION');
        setLiveCaption('');
        await say(
          nurseSay(detectedLang, 'ASK_CONDITION', {
            caregiverName: parsed.caregiverName,
            patientRelation: parsed.patientRelation,
          }),
          detectedLang
        );
        return;
      }

      if (currentStage === 'SETUP_CONDITION') {
        const condition = parsePatientConditionSpeech(text);
        const mergedCondition = p.patientCondition
          ? `${p.patientCondition}, ${condition}`
          : condition;
        setProfile((prev) => ({ ...prev, patientCondition: mergedCondition }));
        setStage('SETUP_CONTACT');
        setLiveCaption('');
        voiceEngine.setPatienceMs(1700);
        await say(
          nurseSay(detectedLang, 'ASK_CONTACT', {
            caregiverName: p.caregiverName,
            patientRelation: p.patientRelation,
            conditions: mergedCondition,
          }),
          detectedLang
        );
        return;
      }

      if (currentStage === 'SETUP_CONTACT') {
        const contact = parseContactSpeech(text);
        const foundPhone = contact.formattedPhone || contact.phone || p.caregiverPhone;
        const foundEmail = contact.email || p.caregiverEmail;

        // Never hallucinate a fake phone number or email! Ask cleanly if neither was understood.
        if (!foundPhone && !foundEmail) {
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? 'मुझे आपका फ़ोन नंबर या जीमेल साफ़ सुनाई नहीं दिया। कृपया 10 अंकों का नंबर धीरे बोलें, या नीचे कीबोर्ड आइकन से टाइप करें।'
              : 'I did not catch your phone number or Gmail clearly. Please say the 10 digits slowly, or tap the keyboard icon below.',
            detectedLang
          );
          return;
        }

        voiceEngine.setPatienceMs(1200);
        setProfile((prev) => ({
          ...prev,
          caregiverPhone: foundPhone || '',
          caregiverEmail: foundEmail || '',
        }));
        setStage('SCAN_SHOW_STRIP');
        setLiveCaption('');
        await say(
          nurseSay(detectedLang, 'ASK_SCAN_STRIP', {
            caregiverName: p.caregiverName,
            patientRelation: p.patientRelation,
          }),
          detectedLang
        );
        return;
      }

      if (currentStage === 'SCAN_SHOW_STRIP') {
        await runCameraFirstEnrollScan(text);
        return;
      }

      if (currentStage === 'SCAN_ASK_TIME') {
        const sched = parseMedicineScheduleSpeech(text);
        const draft = pendingMedRef.current;
        if (draft) {
          const finalized: PrescriptionItem = {
            ...draft,
            slot: sched.slot,
            scheduledTime: sched.scheduledTime,
            doseInstruction: sched.instruction,
            stripLabel: sched.stripRemark || draft.stripLabel,
          };
          setPrescriptions((prev) => [finalized, ...prev]);
          setActiveMedId(finalized.id);
          setPendingMedDraft(null);
          setStage('SCAN_ASK_MORE');
          setLiveCaption('');
          await say(
            nurseSay(detectedLang, 'ASK_MORE', {
              medName: finalized.name,
              medTime: finalized.scheduledTime,
              patientRelation: p.patientRelation,
            }),
            detectedLang
          );
        }
        return;
      }

      if (currentStage === 'SCAN_ASK_MORE') {
        const lower = text.toLowerCase();
        if (/\b(another|more|add|yes|haan|ha|ho|next|aur)\b/i.test(lower) || /(हाँ|हो|और)/.test(text)) {
          setStage('SCAN_SHOW_STRIP');
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? 'ठीक है, अगली दवा का लिखा हुआ हिस्सा कैमरे के सामने रखकर "स्कैन" या उसका नाम बोलिए।'
              : 'Okay, hold the printed side of the next medicine strip in front of the camera and say Scan or its name.',
            detectedLang
          );
        } else {
          setStage('PATIENT_HOME');
          setLiveCaption('');
          await say(
            nurseSay(detectedLang, 'PATIENT_READY', {
              caregiverName: p.caregiverName,
              patientRelation: p.patientRelation,
            }),
            detectedLang
          );
        }
        return;
      }

      if (currentStage === 'PATIENT_HOME') {
        const meds = prescriptionsRef.current;
        const currentTarget = meds.find((m) => m.id === activeMedIdRef.current) || meds[0] || null;
        const parsed = parsePatientUtterance(text, meds, currentTarget);
        setLiveCaption('');

        // Ask about ANY medicine held under camera ("Tell me about this medicine", "Yeh konsi dawa hai?")
        if (
          /\b(tell me about|what is this|which medicine is this|explain this|kya hai yeh|kis kaam)\b/i.test(
            text.toLowerCase()
          )
        ) {
          await verifyMedicineInCamera(true);
          return;
        }

        if (parsed.intent === 'TAKEN_WITH_SYMPTOM' && currentTarget) {
          const med = parsed.matchedPrescription || currentTarget;
          // Symptom alerts always go out, but the dose is only logged TAKEN if speech clarity >= 0.70.
          const marked = passesZeroGuessSafety(confidence);
          if (marked) {
            setPrescriptions((prev) =>
              prev.map((m) => (m.id === med.id ? { ...m, status: 'TAKEN' } : m))
            );
          }
          setStatusBannerTone('ALERT');
          voiceEngine.playChime(true);
          const cg = p.caregiverName || 'your family';
          await say(
            detectedLang === 'hi-IN'
              ? `${marked ? `मैंने ${med.name} दर्ज कर ली है, और` : 'मुझे साफ़ सुनाई नहीं दिया कि आपने गोली ली या नहीं, इसलिए मैंने दर्ज नहीं की। मैंने'} ${cg} को आपकी तकलीफ़ के बारे में तुरंत अलर्ट भेज दिया है। कृपया बैठकर आराम कीजिए।`
              : `${marked ? `I have marked ${med.name} as taken and` : 'I could not hear clearly whether you took your tablet, so I have not marked it. I have'} sent an urgent alert to ${cg} about your ${parsed.matchedSymptom || 'discomfort'}. Please sit down and rest.`,
            detectedLang
          );
          dispatchCaregiverAlert(
            'EMERGENCY',
            `🚨 Urgent: ${p.patientRelation} took ${med.name} but feels ${parsed.matchedSymptom || 'unwell'}`,
            `${p.patientRelation} confirmed taking ${med.name} ${med.dosage} and reported "${text}".`,
            text
          );
          return;
        }

        if (parsed.intent === 'REPORT_SYMPTOM') {
          setStatusBannerTone('ALERT');
          voiceEngine.playChime(true);
          const cg = p.caregiverName || 'your family';
          await say(
            detectedLang === 'hi-IN'
              ? `कृपया आराम से बैठ जाइए। मैं अभी ${cg} को व्हाट्सएप और ईमेल पर अलर्ट भेज रही हूँ।`
              : `Please sit down and rest. I am alerting ${cg} right now about your ${parsed.matchedSymptom || 'discomfort'}.`,
            detectedLang
          );
          dispatchCaregiverAlert(
            'EMERGENCY',
            `🚨 Urgent Discomfort Alert (${parsed.matchedSymptom || 'Unwell'})`,
            `${p.patientRelation} reported feeling unwell: "${text}". Please call immediately.`,
            text
          );
          return;
        }

        if (!passesZeroGuessSafety(confidence)) {
          setStatusBannerTone('ALERT');
          await say(
            detectedLang === 'hi-IN'
              ? 'कमरे में थोड़ा शोर है। मैं अंदाज़ा नहीं लगाऊँगी—कृपया साफ़ बोलिए "चेक करो" या "गोली ले ली"।'
              : 'There is background noise. I will not guess your medicine. Please say clearly: "Check", or "I took it".',
            detectedLang
          );
          return;
        }

        if (parsed.intent === 'YES') {
          const pending = pendingConfirmRef.current;
          pendingConfirmRef.current = null;
          const pm = pending ? prescriptionsRef.current.find((m) => m.id === pending.medId) : null;
          setStatusBannerTone('VERIFY');
          if (pm) {
            await say(
              detectedLang === 'hi-IN'
                ? `ठीक है। ${pm.name} ${pm.dosage} की एक गोली पानी के साथ लीजिए, और लेने के बाद "गोली ले ली" बोलिए।`
                : `Okay. Take one tablet of ${pm.name} ${pm.dosage} with water, then say "I took it".`,
              detectedLang
            );
          } else {
            await say(
              detectedLang === 'hi-IN'
                ? 'क्या आपने गोली ले ली? अगर हाँ, तो साफ़ बोलिए "गोली ले ली"।'
                : 'Did you take your tablet? If so, please say clearly: "I took it".',
              detectedLang
            );
          }
          return;
        }

        if (parsed.intent === 'CONFIRM_TAKEN' && currentTarget) {
          pendingConfirmRef.current = null;
          const med = parsed.matchedPrescription || currentTarget;
          setPrescriptions((prev) =>
            prev.map((m) => (m.id === med.id ? { ...m, status: 'TAKEN' } : m))
          );
          setStatusBannerTone('SUCCESS');
          const cg = p.caregiverName || 'your family';
          await say(
            detectedLang === 'hi-IN'
              ? `बहुत बढ़िया! ${med.name} ${med.dosage} दर्ज हो गई है और ${cg} को सूचना भेज दी गई है।`
              : `Great! I have marked ${med.name} ${med.dosage} as taken and notified ${cg}. Tell me anytime if you feel any discomfort.`,
            detectedLang
          );
          dispatchCaregiverAlert(
            'SUCCESS',
            `✅ Dose Taken: ${med.name} ${med.dosage}`,
            `${p.patientRelation} verified and took ${med.name} (${med.stripLabel}) on time.`,
            text
          );
          return;
        }

        if (
          parsed.intent === 'IDENTIFY_PILL' ||
          /\b(check|verify|show|ready|okay|ok|see|dekho|batao|scan)\b/i.test(text.toLowerCase()) ||
          /(चेक|देखो|बताओ|कौन सी|स्कैन)/.test(text)
        ) {
          if (parsed.matchedPrescription) {
            setActiveMedId(parsed.matchedPrescription.id);
          }
          await verifyMedicineInCamera(false);
          return;
        }

        if (parsed.intent === 'NO') {
          pendingConfirmRef.current = null;
          setStatusBannerTone('ALERT');
          await say(
            detectedLang === 'hi-IN'
              ? 'ठीक है, यह गोली मत लीजिए। दूसरा पत्ता कैमरे के सामने दिखाकर "चेक" बोलिए।'
              : 'Okay, do not take that tablet. Hold the other strip in front of the camera and say "Check".',
            detectedLang
          );
          return;
        }

        await say(
          detectedLang === 'hi-IN'
            ? 'दवा का पत्ता कैमरे के सामने दिखाकर "चेक" बोलिए, या "गोली ले ली" बोलिए।'
            : 'Hold your medicine strip in front of the camera and say "Check", or say "Tell me about this medicine".',
          detectedLang
        );
      }
    },
    [dispatchCaregiverAlert, runCameraFirstEnrollScan, say, verifyMedicineInCamera]
  );

  useEffect(() => {
    voiceEngine.onResult((p: VoiceRecognitionEventPayload) => {
      setLiveCaption(p.transcript);
      if (p.isFinal) {
        void processUserUtterance(p.transcript, simNoisyRef.current ? 0.52 : p.confidence);
      }
    });
    voiceEngine.onStatusChange((st) => {
      setVoiceState(st);
    });
  }, [processUserUtterance]);

  // Real clock-driven wake-up + keep bedside screen awake once armed in Patient Mode.
  useEffect(() => {
    if (stage !== 'PATIENT_HOME') return;
    const stop = startMedicineScheduler({
      getMeds: () => prescriptionsRef.current,
      onDue: (med) => {
        void triggerScheduledReminder(med.id);
      },
    });
    let lock: any = null;
    try {
      (navigator as any).wakeLock
        ?.request('screen')
        .then((l: any) => {
          lock = l;
        })
        .catch(() => {});
    } catch {
      // Wake Lock unsupported
    }
    return () => {
      stop();
      try {
        lock?.release?.();
      } catch {
        // ignore
      }
    };
  }, [stage, triggerScheduledReminder]);

  const handleStartVoiceSetup = async () => {
    setStage('SETUP_WHO');
    await say(nurseSay(nurseLang, 'WELCOME_Q1'), nurseLang);
  };

  const handleEnterPatientMode = async () => {
    setStage('PATIENT_HOME');
    await triggerScheduledReminder();
  };

  const handleResetAll = () => {
    voiceEngine.stopListening();
    window.speechSynthesis?.cancel();
    localStorage.removeItem(STORAGE_PROFILE);
    localStorage.removeItem(STORAGE_MEDS);
    setProfile({
      caregiverName: '',
      caregiverRelation: '',
      patientRelation: 'Grandfather',
      patientCondition: '',
      caregiverPhone: '',
      caregiverEmail: '',
    });
    setPrescriptions([]);
    setAlerts([]);
    setStage('WELCOME');
    setStatusBannerTone('DEFAULT');
    setLiveCaption('');
    setShowTypeInput(false);
    setAiMessage('Tap once to wake your home nurse. Speak in Hindi, English, or Marathi—no typing needed.');
  };

  const handleOrbTap = () => {
    if (voiceState === 'SPEAKING') {
      // Instant barge-in: stop AI speaking and open mic immediately!
      voiceEngine.interruptAndListen();
    } else if (liveCaption) {
      voiceEngine.flushNow();
    } else {
      voiceEngine.startListening();
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedText.trim()) return;
    const msg = typedText.trim();
    setTypedText('');
    setShowTypeInput(false);
    void processUserUtterance(msg, 0.98);
  };

  const hasSavedProfile = Boolean(profile.caregiverName);

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-[420px] min-h-screen sm:min-h-[820px] sm:max-h-[860px] bg-slate-900 sm:rounded-[40px] sm:border-[6px] sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden relative">
        {/* Top Header */}
        <header className="px-5 pt-4 pb-3 flex items-center justify-between border-b border-slate-800/80 bg-slate-900/95">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shadow">
              <Eye className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight leading-none">
                Drishti<span className="text-amber-400">Dawa</span>
              </h1>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                {stage === 'PATIENT_HOME'
                  ? `${profile.patientRelation || 'Elder'} Home Nurse`
                  : stage === 'WELCOME'
                  ? 'Personal Voice & Vision Nurse'
                  : 'Voice Setup'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-black flex items-center gap-1.5 ${
                voiceState === 'LISTENING'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : voiceState === 'SPEAKING'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  voiceState === 'LISTENING'
                    ? 'bg-emerald-400 animate-ping'
                    : voiceState === 'SPEAKING'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-500'
                }`}
              />
              {voiceState === 'LISTENING'
                ? 'Listening'
                : voiceState === 'SPEAKING'
                ? 'Speaking'
                : 'Ready'}
            </span>

            {stage !== 'WELCOME' && (
              <button
                type="button"
                onClick={handleResetAll}
                title="Start Over"
                className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        <canvas ref={canvasRef} className="hidden" />

        {/* ==================== MAIN SCREEN BODY ==================== */}
        <main className="flex-1 flex flex-col justify-between p-5 overflow-y-auto gap-4">
          {/* ---------- 1. WELCOME SCREEN ---------- */}
          {stage === 'WELCOME' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-7 py-6">
              <div className="space-y-2">
                <span className="px-3 py-1 rounded-full bg-amber-400/15 text-amber-300 text-xs font-bold border border-amber-400/30">
                  Home Nurse on Mobile • Reads Any Medicine Strip
                </span>
                <h2 className="text-3xl font-black tracking-tight text-white">
                  Welcome to <span className="text-amber-400">DrishtiDawa</span>
                </h2>
                <p className="text-sm text-slate-300 max-w-[300px] mx-auto leading-relaxed">
                  Speak in Hindi, English, or Marathi. Hold any medicine strip under the camera—DrishtiDawa reads the small print itself and protects your elders.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleStartVoiceSetup()}
                className="relative group w-40 h-40 rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 flex flex-col items-center justify-center shadow-[0_0_50px_rgba(251,191,36,0.35)] hover:scale-105 active:scale-95 transition-all"
              >
                <span className="absolute inset-0 rounded-full border-4 border-amber-300/60 animate-ping opacity-30" />
                <Mic className="w-12 h-12 stroke-[2.5] mb-1" />
                <span className="font-black text-sm tracking-tight">Tap to Begin</span>
                <span className="text-[10px] font-bold opacity-80">Speak Naturally</span>
              </button>

              {hasSavedProfile && (
                <button
                  type="button"
                  onClick={() => void handleEnterPatientMode()}
                  className="px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-amber-300 flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Open {profile.patientRelation}'s Companion ({profile.caregiverName})</span>
                </button>
              )}
            </div>
          )}

          {/* ---------- 2. VOICE-GUIDED SETUP ---------- */}
          {(stage === 'SETUP_WHO' || stage === 'SETUP_CONDITION' || stage === 'SETUP_CONTACT') && (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-center gap-2 pt-1">
                {['SETUP_WHO', 'SETUP_CONDITION', 'SETUP_CONTACT'].map((st, idx) => (
                  <div
                    key={st}
                    className={`h-1.5 rounded-full transition-all ${
                      stage === st
                        ? 'w-10 bg-amber-400'
                        : idx < ['SETUP_WHO', 'SETUP_CONDITION', 'SETUP_CONTACT'].indexOf(stage)
                        ? 'w-6 bg-emerald-400'
                        : 'w-6 bg-slate-800'
                    }`}
                  />
                ))}
              </div>

              <div className="bg-slate-950 border border-amber-400/40 rounded-3xl p-5 shadow-lg space-y-2">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-black uppercase">
                  <Volume2 className="w-4 h-4" />
                  <span>DrishtiDawa Home Nurse</span>
                </div>
                <p className="text-base font-bold text-white leading-snug">{aiMessage}</p>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-amber-400" /> Setup by
                  </span>
                  <span className="font-bold text-white">
                    {profile.caregiverName
                      ? `${profile.caregiverName} (${profile.caregiverRelation}) → ${profile.patientRelation}`
                      : 'Listening…'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <HeartPulse className="w-3.5 h-3.5 text-red-400" /> Health condition
                  </span>
                  <span className="font-bold text-white text-right max-w-[200px] truncate">
                    {profile.patientCondition || (stage === 'SETUP_CONDITION' ? 'Listening…' : '—')}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-400" /> Alert contact
                  </span>
                  <span className="font-bold text-emerald-300 text-right max-w-[200px] truncate">
                    {profile.caregiverPhone || profile.caregiverEmail
                      ? `${profile.caregiverPhone} • ${profile.caregiverEmail}`
                      : stage === 'SETUP_CONTACT'
                      ? 'Listening…'
                      : '—'}
                  </span>
                </div>
              </div>

              {/* Live Voice Orb (Tap to Interrupt / Confirm) + 5% Type Toggle */}
              <div className="flex flex-col items-center gap-2 pb-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleOrbTap}
                    className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${
                      voiceState === 'LISTENING'
                        ? 'bg-emerald-500 text-slate-950 shadow-[0_0_30px_rgba(16,185,129,0.5)] animate-pulse'
                        : 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                    }`}
                    title="Tap to speak immediately or confirm"
                  >
                    <Mic className="w-7 h-7" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTypeInput((p) => !p)}
                    className="p-3 rounded-full bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-700"
                    title="Switch to Type (5% fallback)"
                  >
                    <Keyboard className="w-5 h-5" />
                  </button>
                </div>

                <p className="text-xs text-center font-semibold text-emerald-300 min-h-[20px]">
                  {liveCaption
                    ? `“${liveCaption}”`
                    : voiceState === 'SPEAKING'
                    ? 'Tap mic anytime to interrupt & speak'
                    : 'Speak in Hindi, English, or Marathi…'}
                </p>

                {liveCaption && (
                  <button
                    type="button"
                    onClick={() => voiceEngine.flushNow()}
                    className="px-3 py-1 rounded-full bg-amber-400 text-slate-950 font-black text-[11px]"
                  >
                    Confirm & Continue →
                  </button>
                )}

                {showTypeInput && (
                  <form onSubmit={handleTypedSubmit} className="w-full flex gap-2 mt-1">
                    <input
                      type="text"
                      value={typedText}
                      onChange={(e) => setTypedText(e.target.value)}
                      placeholder="Type your answer…"
                      className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* ---------- 3. CAMERA-FIRST GENERIC MEDICINE SCAN ---------- */}
          {(stage === 'SCAN_SHOW_STRIP' || stage === 'SCAN_ASK_TIME' || stage === 'SCAN_ASK_MORE') && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-amber-400/60 aspect-[4/3] shadow-xl">
                <video
                  ref={bindVideoElement}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${cameraReady ? 'block' : 'hidden'}`}
                />
                {!cameraReady && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs p-4 text-center">
                    <Camera className="w-8 h-8 mb-2 text-amber-400" />
                    <span>{cameraError || 'Opening camera…'}</span>
                  </div>
                )}

                {/* Guide Box matching GUIDE_ROI */}
                <div className="absolute inset-3 border-2 border-dashed border-emerald-400/70 rounded-2xl pointer-events-none flex items-end justify-center pb-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-950/85 text-emerald-300 text-[10px] font-black uppercase">
                    {isScanning
                      ? 'Reading Small Print (4-Frame Sharp Burst)…'
                      : stage === 'SCAN_SHOW_STRIP'
                      ? 'Hold printed side inside box'
                      : 'Label Read ✓'}
                  </span>
                </div>

                {/* Camera-First Scan Trigger (works even without speaking!) */}
                {stage === 'SCAN_SHOW_STRIP' && !isScanning && (
                  <button
                    type="button"
                    onClick={() => void runCameraFirstEnrollScan('')}
                    className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1 shadow-lg"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    <span>Scan Strip</span>
                  </button>
                )}
              </div>

              {pendingMedDraft && (
                <div className="bg-slate-950 border border-emerald-500/50 rounded-2xl p-3 flex items-center gap-3">
                  {pendingMedDraft.visualSignature?.thumbnailDataUrl && (
                    <img
                      src={pendingMedDraft.visualSignature.thumbnailDataUrl}
                      alt={pendingMedDraft.name}
                      className="w-16 h-12 rounded-xl object-cover border border-emerald-400/40 shrink-0"
                    />
                  )}
                  <div className="text-xs min-w-0">
                    <div className="font-black text-emerald-300 truncate">
                      {pendingMedDraft.name} {pendingMedDraft.dosage}
                    </div>
                    <div className="text-slate-300 text-[11px] line-clamp-2">
                      {pendingMedDraft.purpose}
                    </div>
                    {ocrEvidenceNote && (
                      <div className="text-[10px] text-amber-300/80 truncate mt-0.5">
                        {ocrEvidenceNote}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-1.5">
                <div className="text-[10px] font-black uppercase text-amber-400 flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5" /> DrishtiDawa Home Nurse
                </div>
                <p className="text-sm font-bold text-white leading-snug">{aiMessage}</p>
              </div>

              <div className="flex flex-col items-center gap-1.5 pb-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleOrbTap}
                    className={`w-14 h-14 rounded-full flex items-center justify-center ${
                      voiceState === 'LISTENING'
                        ? 'bg-emerald-500 text-slate-950 animate-pulse shadow-[0_0_25px_rgba(16,185,129,0.5)]'
                        : 'bg-amber-400/20 text-amber-300'
                    }`}
                  >
                    <Mic className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTypeInput((p) => !p)}
                    className="p-2.5 rounded-full bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-700"
                    title="Type instead"
                  >
                    <Keyboard className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-emerald-300 font-semibold text-center min-h-[18px]">
                  {liveCaption ? `“${liveCaption}”` : 'Speak or tap "Scan Strip" above…'}
                </p>

                {showTypeInput && (
                  <form onSubmit={handleTypedSubmit} className="w-full flex gap-2 mt-1">
                    <input
                      type="text"
                      value={typedText}
                      onChange={(e) => setTypedText(e.target.value)}
                      placeholder="Type medicine name or schedule…"
                      className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* ---------- 4. ELDER BEDSIDE COMPANION ---------- */}
          {stage === 'PATIENT_HOME' && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div
                className={`rounded-3xl p-4 border-2 transition-all ${
                  statusBannerTone === 'ALERT'
                    ? 'bg-red-600 text-white border-amber-300'
                    : statusBannerTone === 'SUCCESS'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                    : statusBannerTone === 'VERIFY'
                    ? 'bg-amber-400 text-slate-950 border-white'
                    : 'bg-slate-950 text-white border-amber-400/50'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-black uppercase opacity-85 mb-1">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />{' '}
                    {activeMed ? `${activeMed.scheduledTime} • ${activeMed.slot}` : 'Ready to Scan'}
                  </span>
                  <span>{Math.round(lastConfidence * 100)}% Clarity</span>
                </div>
                <h2 className="text-xl font-black leading-tight">
                  {activeMed ? `${activeMed.name} ${activeMed.dosage}` : 'Show Any Medicine Strip'}
                </h2>
                <p className="text-xs font-bold mt-1 opacity-95 leading-snug">{aiMessage}</p>
              </div>

              <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-700 aspect-[4/3]">
                <video
                  ref={bindVideoElement}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${cameraReady ? 'block' : 'hidden'}`}
                />
                {!cameraReady && sampleDataUrl && (
                  <img
                    src={sampleDataUrl}
                    alt="Simulated tabletop with three medicine strips"
                    className="w-full h-full object-cover"
                  />
                )}
                {!cameraReady && !sampleDataUrl && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs">
                    <Camera className="w-8 h-8 mb-1 text-amber-400" />
                    <span>{cameraError || 'Camera Ready'}</span>
                  </div>
                )}
                {!cameraReady && sampleDataUrl && (
                  <div className="absolute top-2 inset-x-3 text-center text-[10px] font-black text-slate-950 bg-amber-400 rounded-full px-2 py-0.5">
                    No webcam — simulated tabletop in use
                  </div>
                )}

                <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void verifyMedicineInCamera(false)}
                    className="px-2.5 py-1 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black"
                  >
                    {isScanning ? 'Reading Strip…' : 'Verify Held Strip'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void verifyMedicineInCamera(true)}
                    className="px-2.5 py-1 rounded-full bg-slate-950/85 text-amber-300 border border-amber-400/40 text-[10px] font-black"
                  >
                    What Is This Pill?
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[10px] font-black">
                <button
                  type="button"
                  onClick={() => {
                    const ms = prescriptionsRef.current;
                    const m = ms.find((x) => x.status === 'PENDING') || ms[0];
                    void triggerScheduledReminder(m?.id);
                  }}
                  className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950"
                >
                  ▶ Simulate wake-up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    simNoisyRef.current = !simNoisyRef.current;
                    setSimNoisy(simNoisyRef.current);
                  }}
                  className={`px-2.5 py-1 rounded-full border ${
                    simNoisy
                      ? 'bg-red-600 text-white border-amber-300'
                      : 'bg-slate-950 text-amber-300 border-amber-400/40'
                  }`}
                >
                  {simNoisy ? 'Noisy room: ON (52% conf)' : 'Noisy room: OFF'}
                </button>
                <span className="px-2 py-1 rounded-full bg-slate-900 text-slate-400 border border-slate-700">
                  Zero-key mode: browser speech + local OCR
                </span>
              </div>

              {prescriptions.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {prescriptions.map((med) => (
                    <div
                      key={med.id}
                      onClick={() => setActiveMedId(med.id)}
                      className={`shrink-0 w-36 p-2.5 rounded-2xl border text-xs cursor-pointer ${
                        med.id === activeMed?.id
                          ? 'bg-slate-950 border-amber-400'
                          : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-black text-white truncate">{med.name}</span>
                        {med.status === 'TAKEN' && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-[10px] text-amber-300 font-bold mt-0.5">
                        {med.scheduledTime} • {med.stripLabel}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {alerts.length > 0 && (
                <div
                  className={`rounded-2xl p-3 border text-xs space-y-1.5 ${
                    alerts[0].severity === 'EMERGENCY'
                      ? 'bg-red-950/90 border-red-500 text-red-100'
                      : 'bg-emerald-950/80 border-emerald-600/60 text-emerald-100'
                  }`}
                >
                  <div className="flex items-center justify-between font-black">
                    <span className="flex items-center gap-1">
                      {alerts[0].severity === 'EMERGENCY' && <AlertTriangle className="w-3.5 h-3.5" />}
                      {alerts[0].title}
                    </span>
                    <span className="text-[10px] opacity-80">{alerts[0].timestamp}</span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    {alerts[0].whatsappDeepLink && (
                      <a
                        href={alerts[0].whatsappDeepLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-black text-[10px] flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> WhatsApp {profile.caregiverName || 'Family'}
                      </a>
                    )}
                    {alerts[0].emailFallbackLink && (
                      <a
                        href={alerts[0].emailFallbackLink}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300 border border-amber-400/40 font-bold text-[10px] flex items-center gap-1"
                      >
                        <Mail className="w-3 h-3" /> Email Alert
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-2xl px-4 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={handleOrbTap}
                      className={`w-10 h-10 rounded-full shrink-0 flex items-center justify-center ${
                        voiceState === 'LISTENING'
                          ? 'bg-emerald-500 text-slate-950 animate-pulse'
                          : 'bg-amber-400/20 text-amber-300'
                      }`}
                    >
                      <Mic className="w-5 h-5" />
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-white">
                        {voiceState === 'LISTENING'
                          ? 'Listening Live — Just Speak'
                          : voiceState === 'SPEAKING'
                          ? 'Tap Mic to Interrupt…'
                          : 'Voice Companion Ready'}
                      </div>
                      <div className="text-[11px] text-emerald-300 truncate">
                        {liveCaption
                          ? `“${liveCaption}”`
                          : 'Say "Check", "What is this?", or "I took it"'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTypeInput((p) => !p)}
                    className="p-2 rounded-xl bg-slate-900 text-slate-300 hover:text-amber-300 border border-slate-800 shrink-0"
                    title="Type instead"
                  >
                    <Keyboard className="w-4 h-4" />
                  </button>
                </div>

                {showTypeInput && (
                  <form onSubmit={handleTypedSubmit} className="w-full flex gap-2">
                    <input
                      type="text"
                      value={typedText}
                      onChange={(e) => setTypedText(e.target.value)}
                      placeholder='Type "Check", "What is this?", or "Goli le liya"…'
                      className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
