import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Mic,
  MicOff,
  Volume2,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  BellRing,
  RotateCcw,
  Upload,
  Sparkles,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Plus,
  Eye,
  Radio,
  Languages,
  Activity,
  Pill,
  Send,
  HelpCircle,
  FileText,
  ExternalLink,
  Mail,
  Sun,
} from 'lucide-react';
import {
  INITIAL_PRESCRIPTIONS,
  PrescriptionItem,
  StripColor,
  DoseSlot,
} from './data/prescriptions';
import {
  voiceEngine,
  LANGUAGE_OPTIONS,
  SupportedLanguage,
  VoiceRecognitionEventPayload,
} from './engines/voiceEngine';
import { parsePatientUtterance } from './engines/phoneticMatcher';
import {
  renderSampleTabletopToCanvas,
  scanTabletopCanvas,
  VisionScanReport,
  DetectedStripResult,
  TabletopLayoutPreset,
} from './engines/visionScanner';
import {
  ClinicalWorkflowState,
  WORKFLOW_STATES_ORDER,
  WhatsAppAlertMessage,
  VoiceTranscriptEntry,
  passesZeroGuessSafety,
  buildLocalizedGuidance,
  buildExternalCaregiverLinks,
} from './engines/stateMachine';
import { CaregiverGuideModal } from './components/CaregiverGuideModal';

const STORAGE_KEY_PRESCRIPTIONS = 'drishti_dawa_prescriptions_v2';
const STORAGE_KEY_PHONE = 'drishti_dawa_caregiver_phone_v2';
const STORAGE_KEY_EMAIL = 'drishti_dawa_caregiver_email_v2';

export default function App() {
  const rawEnvKey = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
  const isZeroKeyLocalMode =
    !rawEnvKey ||
    rawEnvKey.trim() === '' ||
    rawEnvKey.trim() === 'optional_gemini_key_here' ||
    rawEnvKey.trim() === 'your_optional_key_here';

  // Core clinical state
  const [workflowState, setWorkflowState] = useState<ClinicalWorkflowState>('IDLE');
  const [language, setLanguage] = useState<SupportedLanguage>('en-IN');
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PRESCRIPTIONS);
      return saved ? (JSON.parse(saved) as PrescriptionItem[]) : INITIAL_PRESCRIPTIONS;
    } catch {
      return INITIAL_PRESCRIPTIONS;
    }
  });
  const [activeMedId, setActiveMedId] = useState<string>('med-amlodipine');
  const [noisyRoomSimulated, setNoisyRoomSimulated] = useState<boolean>(false);
  const [slurredSpeechSimulated, setSlurredSpeechSimulated] = useState<boolean>(false);
  const [patientSymptoms, setPatientSymptoms] = useState<string[]>([]);

  // Caregiver contacts & Setup Guide modal
  const [guideModalOpen, setGuideModalOpen] = useState<boolean>(false);
  const [caregiverPhone, setCaregiverPhone] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY_PHONE) || '919876543210'
  );
  const [caregiverEmail, setCaregiverEmail] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY_EMAIL) || 'rohan.son@family.in'
  );

  // Voice & Microphone state
  const [isMicListening, setIsMicListening] = useState<boolean>(false);
  const [micStatusNote, setMicStatusNote] = useState<string>(
    'Zero-Touch Voice Ready • Auto-activates on 2:00 PM Alarm or click Mic'
  );
  const [customUtteranceInput, setCustomUtteranceInput] = useState<string>('');
  const [lastConfidence, setLastConfidence] = useState<number>(0.94);

  // Vision & Webcam / Sample Tabletop state
  const [cameraMode, setCameraMode] = useState<'SAMPLE_TABLETOP' | 'LIVE_WEBCAM' | 'UPLOADED_IMAGE'>(
    'SAMPLE_TABLETOP'
  );
  const [layoutPreset, setLayoutPreset] = useState<TabletopLayoutPreset>('BLUE_LEFT_2PM');
  const [isScanningVision, setIsScanningVision] = useState<boolean>(false);
  const [visionReport, setVisionReport] = useState<VisionScanReport | null>(null);
  const [showAllBoxes, setShowAllBoxes] = useState<boolean>(true);
  const [showPlacementGrid, setShowPlacementGrid] = useState<boolean>(true);

  // Patient Giant Banner state
  const [bannerTitle, setBannerTitle] = useState<string>(
    'READY — TRIGGER 2:00 PM ALARM OR ASK "TABLE PAR KONSI GOLI LENI HAI?"'
  );
  const [bannerSub, setBannerSub] = useState<string>(
    'Zero-Touch Voice & Camera Companion • Watching 3 Foil Strips on Tabletop'
  );
  const [bannerTone, setBannerTone] = useState<'IDLE' | 'ALERT' | 'SUCCESS' | 'DANGER'>('IDLE');

  // Transcripts & Caregiver WhatsApp Feed
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([
    {
      id: 'init-1',
      timestamp: '01:59 PM',
      speaker: 'DRISHTI_AI',
      text: 'Namaste Baba! DrishtiDawa bedside companion is active. Afternoon 2:00 PM blood pressure dose (Amlodipine 5 mg - Blue Strip) is scheduled next.',
      confidence: 0.99,
      intentTag: 'SYSTEM_READY',
    },
  ]);

  const initialLinks = buildExternalCaregiverLinks(
    caregiverPhone,
    caregiverEmail,
    'Morning Dose Confirmed (Metformin 500 mg)',
    'Baba verified White Strip and confirmed taking Metformin 500 mg at 9:04 AM.'
  );

  const [whatsappAlerts, setWhatsappAlerts] = useState<WhatsAppAlertMessage[]>([
    {
      id: 'wa-init-1',
      timestamp: '09:04 AM',
      severity: 'SUCCESS',
      title: '9:04 AM Alert: Baba took Metformin 500 mg (Morning Dose)',
      medicationName: 'Metformin 500 mg (White Strip)',
      confidenceBadge: '96% Conf',
      body: 'Verified White Strip on table via camera & voice confirmation ("Haan, le li"). No side effects reported.',
      ...initialLinks,
    },
  ]);

  // Collapsible Caregiver Setup Drawer
  const [caregiverDrawerOpen, setCaregiverDrawerOpen] = useState<boolean>(false);
  const [newMedName, setNewMedName] = useState<string>('');
  const [newMedDosage, setNewMedDosage] = useState<string>('');
  const [newMedColor, setNewMedColor] = useState<StripColor>('blue');
  const [newMedSlot, setNewMedSlot] = useState<DoseSlot>('Afternoon');
  const [newMedAliases, setNewMedAliases] = useState<string>('');

  // Refs for Canvas & Webcam
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const uploadedImageRef = useRef<HTMLImageElement | null>(null);

  const activeMedication =
    prescriptions.find((p) => p.id === activeMedId) || prescriptions[1] || prescriptions[0];

  // Persist prescriptions and caregiver contacts
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PRESCRIPTIONS, JSON.stringify(prescriptions));
      localStorage.setItem(STORAGE_KEY_PHONE, caregiverPhone);
      localStorage.setItem(STORAGE_KEY_EMAIL, caregiverEmail);
    } catch {
      // Ignore storage quota errors
    }
  }, [prescriptions, caregiverPhone, caregiverEmail]);

  const addTranscript = useCallback(
    (
      speaker: VoiceTranscriptEntry['speaker'],
      text: string,
      confidence?: number,
      intentTag?: string,
      isLowConfidenceBlocked?: boolean
    ) => {
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setTranscripts((prev) => [
        {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          speaker,
          text,
          confidence,
          intentTag,
          isLowConfidenceBlocked,
        },
        ...prev.slice(0, 28),
      ]);
    },
    []
  );

  const pushWhatsAppAlert = useCallback(
    (
      severity: WhatsAppAlertMessage['severity'],
      title: string,
      body: string,
      medicationName?: string,
      confidenceBadge?: string,
      patientQuote?: string
    ) => {
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const links = buildExternalCaregiverLinks(caregiverPhone, caregiverEmail, title, body);
      setWhatsappAlerts((prev) => [
        {
          id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          severity,
          title,
          body,
          medicationName,
          confidenceBadge,
          patientQuote,
          ...links,
        },
        ...prev,
      ]);
    },
    [caregiverEmail, caregiverPhone]
  );

  // Draw current frame onto canvas & run Vision Scanner
  const runTabletopVisionScan = useCallback(
    async (
      targetMed: PrescriptionItem,
      forceNoisy?: boolean,
      presetOverride?: TabletopLayoutPreset
    ): Promise<VisionScanReport | null> => {
      const canvas = canvasRef.current;
      if (!canvas) return null;

      setIsScanningVision(true);
      const isLowConf =
        typeof forceNoisy === 'boolean'
          ? forceNoisy
          : noisyRoomSimulated || slurredSpeechSimulated;
      const activePreset = presetOverride || layoutPreset;

      if (cameraMode === 'LIVE_WEBCAM' && videoRef.current && videoRef.current.readyState >= 2) {
        const ctx = canvas.getContext('2d');
        canvas.width = videoRef.current.videoWidth || 900;
        canvas.height = videoRef.current.videoHeight || 520;
        ctx?.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      } else if (cameraMode === 'UPLOADED_IMAGE' && uploadedImageRef.current) {
        const ctx = canvas.getContext('2d');
        canvas.width = 900;
        canvas.height = 520;
        ctx?.drawImage(uploadedImageRef.current, 0, 0, 900, 520);
      } else {
        renderSampleTabletopToCanvas(canvas, isLowConf, activePreset);
      }

      const report = await scanTabletopCanvas(canvas, prescriptions, targetMed, isLowConf);
      setVisionReport(report);
      setIsScanningVision(false);
      return report;
    },
    [cameraMode, layoutPreset, noisyRoomSimulated, prescriptions, slurredSpeechSimulated]
  );

  // Initial render of Sample Tabletop
  useEffect(() => {
    if (canvasRef.current && cameraMode === 'SAMPLE_TABLETOP') {
      renderSampleTabletopToCanvas(
        canvasRef.current,
        noisyRoomSimulated || slurredSpeechSimulated,
        layoutPreset
      );
      void runTabletopVisionScan(
        activeMedication,
        noisyRoomSimulated || slurredSpeechSimulated,
        layoutPreset
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const lowConf = noisyRoomSimulated || slurredSpeechSimulated;
    voiceEngine.setSimulateNoisyRoom(noisyRoomSimulated);
    voiceEngine.setSimulateSlurredSpeech(slurredSpeechSimulated);
    if (canvasRef.current && cameraMode === 'SAMPLE_TABLETOP') {
      renderSampleTabletopToCanvas(canvasRef.current, lowConf, layoutPreset);
    }
  }, [noisyRoomSimulated, slurredSpeechSimulated, cameraMode, layoutPreset]);

  // Handle incoming patient speech
  const handlePatientSpeechPayload = useCallback(
    async (payload: VoiceRecognitionEventPayload) => {
      if (!payload.isFinal) return;

      setLastConfidence(payload.confidence);
      const parsed = parsePatientUtterance(payload.transcript, prescriptions, activeMedication);
      const safetyPassed = passesZeroGuessSafety(payload.confidence);

      addTranscript(
        'PATIENT',
        payload.transcript,
        payload.confidence,
        parsed.intent,
        !safetyPassed
      );

      // 0. If patient asks to repeat louder ("Sunai nahi diya, phir se zor se bolo")
      if (parsed.intent === 'REPEAT_LOUDER') {
        voiceEngine.repeatLastSpoken(language);
        addTranscript(
          'DRISHTI_AI',
          'Re-playing last voice instruction with Another-Room Loud Chime at 0.87x Elder Cadence.',
          0.99,
          'REPEATED_LOUDER'
        );
        return;
      }

      // 1. Combined Step 3 Core Flow: "Goli le liya, par thoda chakkar aa raha hai"
      if (parsed.intent === 'TAKEN_WITH_SYMPTOM') {
        const targetMed = parsed.matchedPrescription || activeMedication;
        const symName = 'Dizziness (Chakkar)';
        setPrescriptions((prev) =>
          prev.map((m) => (m.id === targetMed.id ? { ...m, status: 'TAKEN' } : m))
        );
        setPatientSymptoms((prev) =>
          prev.includes(symName) ? prev : [symName, ...prev]
        );

        const guidance = buildLocalizedGuidance(
          language,
          'TAKEN_WITH_SYMPTOM',
          targetMed,
          null,
          parsed.matchedSymptom
        );
        setWorkflowState('FAMILY_ALERT_SENT');
        setBannerTone('DANGER');
        setBannerTitle(guidance.bannerTitle);
        setBannerSub(guidance.bannerSub);
        voiceEngine.playAnotherRoomLoudChime(true);
        voiceEngine.speak(guidance.speech, language);

        addTranscript('DRISHTI_AI', guidance.speech, payload.confidence, 'TAKEN_AND_SYMPTOM_LOGGED');
        pushWhatsAppAlert(
          'EMERGENCY',
          `2:04 PM Alert: Baba took ${targetMed.name} ${targetMed.dosage}, but reported feeling dizzy`,
          `Afternoon dose marked TAKEN in green. Symptom "Dizziness (${parsed.matchedSymptom})" logged. Baba instructed to sit back and rest. Please call or check immediately.`,
          `${targetMed.name} ${targetMed.dosage} (${targetMed.stripLabel})`,
          `${Math.round(payload.confidence * 100)}% Voice Conf`,
          `"${payload.transcript}"`
        );
        return;
      }

      // 2. Standalone Symptom / Emergency report
      if (parsed.intent === 'REPORT_SYMPTOM') {
        const symName = `Dizziness / ${parsed.matchedSymptom || 'Chakkar'}`;
        setPatientSymptoms((prev) =>
          prev.includes(symName) ? prev : [symName, ...prev]
        );

        const guidance = buildLocalizedGuidance(
          language,
          'SYMPTOM_EMERGENCY',
          activeMedication,
          null,
          parsed.matchedSymptom
        );
        setWorkflowState('FAMILY_ALERT_SENT');
        setBannerTone('DANGER');
        setBannerTitle(guidance.bannerTitle);
        setBannerSub(guidance.bannerSub);
        voiceEngine.playAnotherRoomLoudChime(true);
        voiceEngine.speak(guidance.speech, language);

        addTranscript('DRISHTI_AI', guidance.speech, 0.99, 'EMERGENCY_ALERT');
        pushWhatsAppAlert(
          'EMERGENCY',
          `🚨 URGENT 2:04 PM Alert: Baba reported "${parsed.matchedSymptom?.toUpperCase()}"`,
          `DrishtiDawa instructed patient NOT to take any unverified pill and to sit back and rest immediately. Urgent WhatsApp & Email dispatched.`,
          `${activeMedication.name} ${activeMedication.dosage}`,
          `${Math.round(payload.confidence * 100)}% Voice Conf`,
          `"${payload.transcript}"`
        );
        return;
      }

      // 3. Enforce Zero-Guess Safety Rule when voice confidence < 0.70 (Noisy Room or Slurred Speech)
      if (!safetyPassed) {
        const isSlurred = payload.simulatedSlurred || slurredSpeechSimulated;
        const guidance = buildLocalizedGuidance(
          language,
          isSlurred ? 'SAFETY_YES_NO_LOCK' : 'LOW_CONFIDENCE_LOCK',
          parsed.matchedPrescription || activeMedication
        );
        setWorkflowState('CONFIRM_YES_NO');
        setBannerTone('DANGER');
        setBannerTitle(guidance.bannerTitle);
        setBannerSub(guidance.bannerSub);
        voiceEngine.speak(guidance.speech, language, true);

        addTranscript(
          'SAFETY_GUARD',
          `Zero-Guess Safety Rule (<70%): Voice confidence ${Math.round(
            payload.confidence * 100
          )}% is below 0.70 threshold. ${guidance.speech}`,
          payload.confidence,
          isSlurred ? 'YES_NO_VOICE_LOCK' : 'RETRY_NOISE_GUARD',
          true
        );

        pushWhatsAppAlert(
          'WARNING',
          `⚠️ Safety Lock Triggered (${Math.round(payload.confidence * 100)}% Conf < 70%)`,
          `Room noise or slurred speech detected. DrishtiDawa refused to guess a medicine name and initiated a strict Yes/No confirmation loop.`,
          `${(parsed.matchedPrescription || activeMedication).name} ${(parsed.matchedPrescription || activeMedication).dosage}`,
          `${Math.round(payload.confidence * 100)}% Conf (<70%)`,
          `"${payload.transcript}"`
        );
        return;
      }

      // 4. Handle IDENTIFY_PILL ("Table par konsi goli leni hai?")
      if (parsed.intent === 'IDENTIFY_PILL') {
        const targetMed = parsed.matchedPrescription || activeMedication;
        setActiveMedId(targetMed.id);
        setWorkflowState('SCANNING_TABLE');
        setBannerTone('ALERT');
        setBannerTitle(`SCANNING TABLETOP FOR ${targetMed.name.toUpperCase()}...`);
        setBannerSub('Running Canvas HSV Color-Zone + Blur/Light Check + Tesseract.js v7 OCR');

        const scanRes = await runTabletopVisionScan(
          targetMed,
          noisyRoomSimulated || slurredSpeechSimulated
        );
        const strip: DetectedStripResult | null = scanRes?.matchedStrip || null;

        if (!scanRes || !scanRes.passedZeroGuessSafety) {
          const lockGuidance = buildLocalizedGuidance(language, 'LOW_CONFIDENCE_LOCK', targetMed, strip);
          setWorkflowState('CONFIRM_YES_NO');
          setBannerTone('DANGER');
          setBannerTitle(lockGuidance.bannerTitle);
          setBannerSub(lockGuidance.bannerSub);
          voiceEngine.speak(lockGuidance.speech, language, true);
          addTranscript(
            'SAFETY_GUARD',
            lockGuidance.speech,
            scanRes?.overallConfidence || 0.58,
            'VISION_LOW_CONF',
            true
          );
          return;
        }

        const foundGuidance = buildLocalizedGuidance(language, 'SCAN_FOUND', targetMed, strip);
        setWorkflowState('CONFIRM_YES_NO');
        setBannerTone('ALERT');
        setBannerTitle(foundGuidance.bannerTitle);
        setBannerSub(foundGuidance.bannerSub);
        voiceEngine.speak(foundGuidance.speech, language, true);
        addTranscript(
          'DRISHTI_AI',
          foundGuidance.speech,
          scanRes.overallConfidence,
          `HIGHLIGHT_${strip?.spatialZone || 'LEFT'}_GREEN`
        );
        return;
      }

      // 5. Handle YES or CONFIRM_TAKEN
      if (parsed.intent === 'YES' || parsed.intent === 'CONFIRM_TAKEN') {
        const targetMed = parsed.matchedPrescription || activeMedication;
        setPrescriptions((prev) =>
          prev.map((m) => (m.id === targetMed.id ? { ...m, status: 'TAKEN' } : m))
        );

        const doneGuidance = buildLocalizedGuidance(language, 'DOSE_CONFIRMED', targetMed);
        setWorkflowState('FAMILY_ALERT_SENT');
        setBannerTone('SUCCESS');
        setBannerTitle(doneGuidance.bannerTitle);
        setBannerSub(doneGuidance.bannerSub);
        voiceEngine.speak(doneGuidance.speech, language);

        addTranscript('DRISHTI_AI', doneGuidance.speech, payload.confidence, 'DOSE_LOGGED');
        pushWhatsAppAlert(
          'SUCCESS',
          `✅ 2:04 PM Alert: Baba took ${targetMed.name} ${targetMed.dosage}`,
          `Verified ${targetMed.stripLabel} via camera & patient voice confirmation (${Math.round(
            payload.confidence * 100
          )}% confidence).`,
          `${targetMed.name} ${targetMed.dosage} (${targetMed.scheduledTime})`,
          `${Math.round(payload.confidence * 100)}% Conf`,
          `"${payload.transcript}"`
        );
        return;
      }

      // 6. Handle NO (patient says No / check table again)
      if (parsed.intent === 'NO') {
        const abortGuidance = buildLocalizedGuidance(language, 'WRONG_PILL_ABORT', activeMedication);
        setWorkflowState('SCANNING_TABLE');
        setBannerTone('DANGER');
        setBannerTitle(abortGuidance.bannerTitle);
        setBannerSub(abortGuidance.bannerSub);
        voiceEngine.speak(abortGuidance.speech, language, true);

        addTranscript('SAFETY_GUARD', abortGuidance.speech, payload.confidence, 'RECHECK_TABLE');
        pushWhatsAppAlert(
          'WARNING',
          `🛑 Dose Paused by Patient ("No / Nahi")`,
          `Baba said No during ${activeMedication.name} ${activeMedication.dosage} confirmation. Re-scanning tabletop.`,
          `${activeMedication.name} ${activeMedication.dosage}`,
          `${Math.round(payload.confidence * 100)}% Conf`,
          `"${payload.transcript}"`
        );
        return;
      }

      // 7. Strict prescription lock fallback
      const fallbackMsg =
        'Please ask: "Table par konsi goli leni hai?" or confirm "Goli le liya, par thoda chakkar aa raha hai."';
      addTranscript('DRISHTI_AI', fallbackMsg, 0.95, 'PRESCRIPTION_LOCK_GUARD');
      voiceEngine.speak(fallbackMsg, language, true);
    },
    [
      activeMedication,
      addTranscript,
      language,
      noisyRoomSimulated,
      prescriptions,
      pushWhatsAppAlert,
      runTabletopVisionScan,
      slurredSpeechSimulated,
    ]
  );

  // Bind VoiceEngine callbacks
  useEffect(() => {
    voiceEngine.onResult((payload) => {
      void handlePatientSpeechPayload(payload);
    });
    voiceEngine.onStatusChange((listening, err) => {
      setIsMicListening(listening);
      if (err) {
        setMicStatusNote(err);
      } else if (listening) {
        setMicStatusNote(`Active Listening (${language}) • Zero-Touch Hands-Free Mode`);
      } else {
        setMicStatusNote('Mic standby • Auto-opens on 2:00 PM Wake-Up or use 1-Click Voice Triggers');
      }
    });
  }, [handlePatientSpeechPayload, language]);

  const handleLanguageChange = (newLang: SupportedLanguage) => {
    setLanguage(newLang);
    voiceEngine.setLanguage(newLang);
  };

  const toggleMicrophone = () => {
    if (isMicListening) {
      voiceEngine.stopListening();
    } else {
      voiceEngine.startListening();
    }
  };

  // Start / Stop Live Webcam
  const handleStartLiveWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 900 }, height: { ideal: 520 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraMode('LIVE_WEBCAM');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setMicStatusNote('Webcam unavailable or permission denied — Using Built-in Sample Tabletop Strips.');
      handleLoadSampleTabletop('BLUE_LEFT_2PM');
    }
  };

  const stopWebcamStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const handleLoadSampleTabletop = (preset: TabletopLayoutPreset = layoutPreset) => {
    stopWebcamStream();
    setCameraMode('SAMPLE_TABLETOP');
    setLayoutPreset(preset);
    if (canvasRef.current) {
      const lowConf = noisyRoomSimulated || slurredSpeechSimulated;
      renderSampleTabletopToCanvas(canvasRef.current, lowConf, preset);
      void runTabletopVisionScan(activeMedication, lowConf, preset);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopWebcamStream();
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        uploadedImageRef.current = img;
        setCameraMode('UPLOADED_IMAGE');
        if (canvasRef.current) {
          const ctx = canvasRef.current.getContext('2d');
          canvasRef.current.width = 900;
          canvasRef.current.height = 520;
          ctx?.drawImage(img, 0, 0, 900, 520);
          void runTabletopVisionScan(
            activeMedication,
            noisyRoomSimulated || slurredSpeechSimulated
          );
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  // STEP 1 CORE FLOW: Trigger 2:00 PM Proactive Wake-Up Alarm + Loud Chime + Auto-Open Mic
  const handleTrigger2PmAlarm = async () => {
    const bpMed =
      prescriptions.find((p) => p.id === 'med-amlodipine') ||
      prescriptions.find((p) => p.stripColor === 'blue') ||
      prescriptions[0];

    setActiveMedId(bpMed.id);
    setWorkflowState('WAKE_ALERT');

    // Play loud multi-tone Web Audio chime for elderly patients in another room
    voiceEngine.playAnotherRoomLoudChime(false);

    const wakeGuidance = buildLocalizedGuidance(language, 'WAKE_2PM', bpMed);
    setBannerTone('ALERT');
    setBannerTitle('TIME FOR MEDICINE — 2:00 PM');
    setBannerSub(wakeGuidance.bannerSub);

    // Speaks aloud and automatically switches microphone to active listening mode without any screen tap
    voiceEngine.speak(wakeGuidance.speech, language, true);
    addTranscript('DRISHTI_AI', wakeGuidance.speech, 0.99, 'PROACTIVE_WAKE_2PM');
  };

  // Escalation when patient is in another room and hasn't answered
  const handleAnotherRoomChimeEscalation = () => {
    voiceEngine.playAnotherRoomLoudChime(true);
    const esc = buildLocalizedGuidance(language, 'ANOTHER_ROOM_ESCALATION', activeMedication);
    setWorkflowState('WAKE_ALERT');
    setBannerTone('ALERT');
    setBannerTitle(esc.bannerTitle);
    setBannerSub(esc.bannerSub);
    voiceEngine.speak(esc.speech, language, true);
    addTranscript('DRISHTI_AI', esc.speech, 0.99, 'ANOTHER_ROOM_CHIME');
    pushWhatsAppAlert(
      'WARNING',
      `🔔 2:10 PM Reminder Escalation: Baba in Another Room`,
      `Loud Multi-Tone Acoustic Chime repeated for ${activeMedication.name} ${activeMedication.dosage}. If unacknowledged in 5 mins, fallback email alert triggers.`,
      `${activeMedication.name} ${activeMedication.dosage}`,
      'Loud Beacon Active'
    );
  };

  // Toggle Noisy Room (<70% Conf)
  const handleToggleNoisyRoom = () => {
    const nextState = !noisyRoomSimulated;
    setNoisyRoomSimulated(nextState);
    if (nextState) setSlurredSpeechSimulated(false);

    if (nextState) {
      setLastConfidence(0.58);
      const lockGuidance = buildLocalizedGuidance(language, 'LOW_CONFIDENCE_LOCK', activeMedication);
      setBannerTone('DANGER');
      setBannerTitle(lockGuidance.bannerTitle);
      setBannerSub(lockGuidance.bannerSub);
      addTranscript(
        'SAFETY_GUARD',
        'Noisy Room Mode Active (<70% Confidence): Simulating ceiling fan / TV noise. Zero-Guess Safety Rule armed.',
        0.58,
        'NOISY_ROOM_ON',
        true
      );
    } else {
      setLastConfidence(0.94);
      setBannerTone('IDLE');
      setBannerTitle('ROOM NOISE CLEARED — NORMAL CLARITY RESTORED (>=90%)');
      setBannerSub('Zero-Touch Voice & Camera Companion Ready');
    }
  };

  // Toggle Slurred / Confused Post-Stroke Speech (<70% Safety Yes/No Lock)
  const handleToggleSlurredSpeech = () => {
    const nextState = !slurredSpeechSimulated;
    setSlurredSpeechSimulated(nextState);
    if (nextState) setNoisyRoomSimulated(false);

    if (nextState) {
      setLastConfidence(0.61);
      const lockGuidance = buildLocalizedGuidance(language, 'SAFETY_YES_NO_LOCK', activeMedication);
      setWorkflowState('CONFIRM_YES_NO');
      setBannerTone('DANGER');
      setBannerTitle(lockGuidance.bannerTitle);
      setBannerSub(lockGuidance.bannerSub);
      voiceEngine.speak(lockGuidance.speech, language, true);
      addTranscript(
        'SAFETY_GUARD',
        `Slurred / Confused Speech Safety Loop (<70%): "${lockGuidance.speech}"`,
        0.61,
        'SLURRED_YES_NO_LOCK',
        true
      );
    } else {
      setLastConfidence(0.94);
      setBannerTone('IDLE');
    }
  };

  // Reset Demo
  const handleResetDemo = () => {
    window.speechSynthesis?.cancel();
    localStorage.removeItem(STORAGE_KEY_PRESCRIPTIONS);
    setPrescriptions(INITIAL_PRESCRIPTIONS);
    setActiveMedId('med-amlodipine');
    setNoisyRoomSimulated(false);
    setSlurredSpeechSimulated(false);
    setPatientSymptoms([]);
    voiceEngine.setSimulateNoisyRoom(false);
    voiceEngine.setSimulateSlurredSpeech(false);
    setWorkflowState('IDLE');
    setLastConfidence(0.94);
    setBannerTone('IDLE');
    setBannerTitle('READY — TRIGGER 2:00 PM ALARM OR ASK "TABLE PAR KONSI GOLI LENI HAI?"');
    setBannerSub('Zero-Touch Voice & Camera Companion • Watching 3 Foil Strips on Tabletop');

    setTranscripts([
      {
        id: `reset-${Date.now()}`,
        timestamp: '02:00 PM',
        speaker: 'DRISHTI_AI',
        text: 'Reset Complete. 3 Indian prescriptions loaded (Metformin 500mg White, Amlodipine 5mg Blue, EcoSprin 75mg Red).',
        confidence: 0.99,
        intentTag: 'READY',
      },
    ]);

    setWhatsappAlerts([
      {
        id: `wa-reset-${Date.now()}`,
        timestamp: '09:04 AM',
        severity: 'SUCCESS',
        title: '9:04 AM Alert: Baba took Metformin 500 mg (Morning Dose)',
        medicationName: 'Metformin 500 mg (White Strip)',
        confidenceBadge: '96% Conf',
        body: 'Verified White Strip on table via camera & voice confirmation ("Haan, le li").',
        ...initialLinks,
      },
    ]);

    if (canvasRef.current && cameraMode === 'SAMPLE_TABLETOP') {
      renderSampleTabletopToCanvas(canvasRef.current, false, 'BLUE_LEFT_2PM');
      void runTabletopVisionScan(INITIAL_PRESCRIPTIONS[1], false, 'BLUE_LEFT_2PM');
    }
  };

  const handleAddPrescription = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMedName.trim() || !newMedDosage.trim()) return;

    const stripLabelMap: Record<StripColor, string> = {
      white: 'White Strip',
      blue: 'Blue Strip',
      red: 'Red Strip',
    };
    const timeMap: Record<DoseSlot, string> = {
      Morning: '9:00 AM',
      Afternoon: '2:00 PM',
      Night: '9:00 PM',
    };

    const customAliases = newMedAliases
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const newItem: PrescriptionItem = {
      id: `med-${Date.now()}`,
      name: newMedName.trim(),
      dosage: newMedDosage.trim(),
      stripColor: newMedColor,
      stripLabel: stripLabelMap[newMedColor],
      slot: newMedSlot,
      scheduledTime: timeMap[newMedSlot],
      status: 'PENDING',
      purpose: 'Doctor Prescribed Medication',
      aliases: [newMedName.trim().toLowerCase(), newMedColor, ...customAliases],
      ocrKeywords: [newMedName.trim().toUpperCase(), newMedDosage.trim().toUpperCase()],
      spokenHintHiEn: `${newMedSlot} ki ${stripLabelMap[newMedColor]} ${newMedName.trim()} ${newMedDosage.trim()}`,
      spokenHintMrEn: `${newMedSlot} chi ${stripLabelMap[newMedColor]} ${newMedName.trim()} ${newMedDosage.trim()}`,
      spokenHintHi: `${newMedName.trim()} ${newMedDosage.trim()} (${stripLabelMap[newMedColor]})`,
    };

    setPrescriptions((prev) => [...prev, newItem]);
    setNewMedName('');
    setNewMedDosage('');
    setNewMedAliases('');
  };

  const currentLangOption =
    LANGUAGE_OPTIONS.find((l) => l.code === language) || LANGUAGE_OPTIONS[0];

  const stripBoxesToDisplay: DetectedStripResult[] = visionReport
    ? showAllBoxes
      ? visionReport.allDetectedStrips
      : visionReport.matchedStrip
      ? [visionReport.matchedStrip]
      : []
    : [];

  const isLowConfActive = noisyRoomSimulated || slurredSpeechSimulated;

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between pb-24">
      {/* Caregiver Step-by-Step Setup & Architecture Modal */}
      <CaregiverGuideModal
        isOpen={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        caregiverPhone={caregiverPhone}
        setCaregiverPhone={setCaregiverPhone}
        caregiverEmail={caregiverEmail}
        setCaregiverEmail={setCaregiverEmail}
      />

      {/* ==================== TOP BAR ==================== */}
      <header className="border-b-2 border-slate-800 bg-slate-900/95 px-4 py-2.5 sticky top-0 z-30 shadow-lg">
        <div className="max-w-[1620px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          {/* Brand Title */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-black text-xl shadow-md shadow-amber-400/20">
              <Eye className="w-6 h-6 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black tracking-tight text-white">
                  Drishti<span className="text-amber-400">Dawa</span>
                </h1>
                <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40">
                  Zero-Touch Voice & Vision Companion
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Built for Elderly Stroke Survivors, Amputees & Hand-Disabled Patients in India
              </p>
            </div>
          </div>

          {/* 5-Stage Clinical State Machine Visual Indicator */}
          <nav
            aria-label="5-Stage Clinical Workflow State Machine"
            className="flex items-center gap-1 bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-800 overflow-x-auto"
          >
            {WORKFLOW_STATES_ORDER.map((item, idx) => {
              const isCurrent = workflowState === item.state;
              const currentIdx = WORKFLOW_STATES_ORDER.findIndex((s) => s.state === workflowState);
              const isCompleted = idx < currentIdx;

              return (
                <React.Fragment key={item.state}>
                  <button
                    type="button"
                    onClick={() => setWorkflowState(item.state)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-extrabold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                      isCurrent
                        ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-200 shadow-md'
                        : isCompleted
                        ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/60'
                        : 'bg-slate-900 text-slate-400 border border-slate-800'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-black ${
                        isCurrent
                          ? 'bg-slate-950 text-amber-400'
                          : isCompleted
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.stepNumber}
                    </span>
                    <span>{item.shortLabel}</span>
                  </button>
                  {idx < WORKFLOW_STATES_ORDER.length - 1 && (
                    <span className="text-slate-600 font-bold text-xs">→</span>
                  )}
                </React.Fragment>
              );
            })}
          </nav>

          {/* Language Selector, Caregiver Setup Guide, Pitch Deck PDF, & Zero-Key Badge */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
              <Languages className="w-3.5 h-3.5 text-amber-400 ml-1.5 mr-1" />
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => handleLanguageChange(opt.code)}
                  className={`px-2 py-1 rounded-lg text-xs font-bold transition-colors ${
                    language === opt.code
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.shortName}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setGuideModalOpen(true)}
              className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-xs font-extrabold flex items-center gap-1"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Caregiver Setup Guide</span>
            </button>

            <a
              href="/pitch-deck.html"
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Pitch Deck PDF</span>
            </a>

            <div
              data-testid="zero-key-mode-badge"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-950/80 border border-emerald-600/50 text-emerald-300 text-[11px] font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>
                {isZeroKeyLocalMode
                  ? 'Local Zero-Key Mode Active (Optional Cloud AI Key Not Set)'
                  : 'Hybrid Cloud + Local Safety Mode Active'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ==================== MAIN SPLIT-SCREEN WORKSPACE ==================== */}
      <main className="max-w-[1620px] w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-4">
        {/* ==================== LEFT PANEL: PATIENT VIEW (7 COLS) ==================== */}
        <section
          aria-label="Patient Zero-Touch View"
          className="lg:col-span-7 flex flex-col gap-4"
        >
          {/* Giant High-Contrast Flashing Status Banner */}
          <div
            role="status"
            aria-live="assertive"
            className={`rounded-2xl p-4 border-4 shadow-xl transition-all ${
              bannerTone === 'ALERT'
                ? 'bg-amber-400 text-slate-950 border-white animate-pulse-fast'
                : bannerTone === 'DANGER'
                ? 'bg-red-600 text-white border-amber-300 animate-pulse-fast'
                : bannerTone === 'SUCCESS'
                ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                : 'bg-slate-900 text-white border-amber-400/70'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                {bannerTone === 'DANGER' ? (
                  <ShieldAlert className="w-10 h-10 shrink-0 stroke-[2.5]" />
                ) : bannerTone === 'SUCCESS' ? (
                  <CheckCircle2 className="w-10 h-10 shrink-0 stroke-[2.5]" />
                ) : (
                  <BellRing className="w-10 h-10 shrink-0 stroke-[2.5]" />
                )}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black uppercase tracking-wider opacity-85">
                      STATE: {workflowState} • TARGET: {activeMedication.name.toUpperCase()}{' '}
                      {activeMedication.dosage} ({activeMedication.stripLabel.toUpperCase()})
                    </span>
                    {isLowConfActive && (
                      <span className="px-2 py-0.5 rounded bg-amber-300 text-slate-950 font-black text-[11px] uppercase">
                        RETRY BADGE • &lt;70% ZERO-GUESS LOCK
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl md:text-3xl font-black tracking-tight leading-tight mt-0.5">
                    {bannerTitle}
                  </h2>
                  <p className="text-sm md:text-base font-bold mt-1 opacity-95">{bannerSub}</p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    voiceEngine.speak(`${bannerTitle}. ${bannerSub}`, language, true)
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-950/90 text-amber-300 hover:bg-slate-900 font-bold text-xs flex items-center gap-1.5 border border-amber-400/40"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Speak Aloud</span>
                </button>
                <button
                  type="button"
                  onClick={handleAnotherRoomChimeEscalation}
                  className="px-3 py-1.5 rounded-xl bg-slate-950/90 text-sky-300 hover:bg-slate-900 font-bold text-xs flex items-center gap-1.5 border border-sky-400/40"
                  title="Play High-Decibel Chime if Patient is in Another Room"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Loud Room Chime</span>
                </button>
              </div>
            </div>
          </div>

          {/* Tabletop Camera / Sample Blister Strip Viewport with Green Bounding Box Overlay */}
          <div className="bg-slate-900 border-2 border-slate-800 rounded-2xl overflow-hidden shadow-xl flex flex-col">
            {/* Camera Control Header */}
            <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-amber-400" />
                <span className="font-extrabold text-xs md:text-sm tracking-wide">
                  LIVE TABLETOP STRIP VISION (HSV Color-Zone + Blur/Light Guard + Tesseract.js v7)
                </span>
                {isScanningVision && (
                  <span className="px-2 py-0.5 text-xs font-black rounded bg-amber-400 text-slate-950 animate-pulse">
                    SCANNING...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    handleLoadSampleTabletop(
                      layoutPreset === 'BLUE_LEFT_2PM' ? 'STANDARD_3_STRIPS' : 'BLUE_LEFT_2PM'
                    )
                  }
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 transition-all ${
                    cameraMode === 'SAMPLE_TABLETOP'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    Sample Strips ({layoutPreset === 'BLUE_LEFT_2PM' ? 'Blue Left' : 'Blue Center'})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleStartLiveWebcam}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 transition-all ${
                    cameraMode === 'LIVE_WEBCAM'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Live Webcam</span>
                </button>

                <label className="px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void runTabletopVisionScan(activeMedication, isLowConfActive)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-sky-500 text-slate-950 hover:bg-sky-400"
                >
                  Scan Now
                </button>
              </div>
            </div>

            {/* Visual Canvas + Live Video + Dynamic Bounding Box Overlays */}
            <div className="relative w-full aspect-[16/9] max-h-[395px] bg-slate-950 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  cameraMode === 'LIVE_WEBCAM' ? 'block' : 'hidden'
                }`}
              />

              <canvas
                ref={canvasRef}
                className={`w-full h-full object-contain ${
                  cameraMode === 'LIVE_WEBCAM' ? 'hidden' : 'block'
                }`}
              />

              {/* Caregiver 3-Zone Tabletop Alignment Tray Guide Overlay */}
              {showPlacementGrid && (
                <div className="absolute inset-x-4 top-3 flex justify-between pointer-events-none text-[10px] font-black uppercase tracking-wider opacity-75">
                  <span className="px-2 py-0.5 rounded bg-slate-950/80 text-sky-300 border border-sky-500/30">
                    Tray Zone 1: LEFT
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-950/80 text-sky-300 border border-sky-500/30">
                    Tray Zone 2: CENTER
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-950/80 text-sky-300 border border-sky-500/30">
                    Tray Zone 3: RIGHT
                  </span>
                </div>
              )}

              {/* Dynamic Green Bounding Box Overlays */}
              {stripBoxesToDisplay.map((strip) => {
                const isTarget = strip.prescription.id === activeMedication.id;
                const isSafe = strip.combinedConfidence >= 0.70 && !isLowConfActive;

                return (
                  <div
                    key={`${strip.spatialZone}-${strip.prescription.id}`}
                    style={{
                      left: `${strip.boundingBox.x}%`,
                      top: `${strip.boundingBox.y}%`,
                      width: `${strip.boundingBox.width}%`,
                      height: `${strip.boundingBox.height}%`,
                    }}
                    onClick={() => {
                      setActiveMedId(strip.prescription.id);
                      void runTabletopVisionScan(strip.prescription, isLowConfActive);
                    }}
                    title="Click strip to set as active target"
                    className={`absolute rounded-2xl cursor-pointer transition-all flex flex-col justify-between p-2.5 ${
                      isTarget
                        ? isSafe
                          ? 'border-[5px] border-emerald-400 bg-emerald-500/15 shadow-[0_0_28px_rgba(52,211,153,0.55)] z-10'
                          : 'border-[5px] border-red-500 bg-red-500/20 shadow-[0_0_28px_rgba(239,68,68,0.55)] z-10'
                        : 'border-2 border-dashed border-slate-300/50 bg-slate-950/20 hover:border-amber-300'
                    }`}
                  >
                    <div
                      className={`px-2 py-1 rounded-lg text-xs font-black tracking-tight shadow flex items-center justify-between gap-1 ${
                        isTarget
                          ? isSafe
                            ? 'bg-emerald-400 text-slate-950'
                            : 'bg-red-600 text-white'
                          : 'bg-slate-900/90 text-slate-200 border border-slate-700'
                      }`}
                    >
                      <span>
                        {strip.spatialZone}: {strip.prescription.name} {strip.prescription.dosage}
                      </span>
                      <span>{Math.round(strip.combinedConfidence * 100)}%</span>
                    </div>

                    <div className="bg-slate-950/90 border border-slate-700/80 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-200 flex items-center justify-between">
                      <span className="uppercase text-amber-300">
                        {strip.prescription.stripLabel} • {strip.prescription.slot}
                      </span>
                      <span className="text-emerald-300 font-black">
                        {isTarget ? '★ PICK THIS STRIP' : 'Inspect'}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Bottom Overlay Bar showing Frame Quality (Brightness/Sharpness) & OCR */}
              <div className="absolute bottom-2 left-3 right-3 bg-slate-950/92 border border-slate-800 rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="font-bold text-slate-300">
                    Light: {visionReport?.frameQuality.brightnessScore ?? 88}% | Sharpness:{' '}
                    {visionReport?.frameQuality.sharpnessScore ?? 92}%
                  </span>
                  <span className="text-slate-500">•</span>
                  <code className="text-amber-300 font-mono font-bold">
                    {visionReport?.rawOcrText
                      ? visionReport.rawOcrText.slice(0, 42)
                      : 'AMLODIPINE 5 MG | METFORMIN 500 MG'}
                  </code>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowPlacementGrid((p) => !p)}
                    className="text-slate-300 hover:underline font-bold"
                  >
                    {showPlacementGrid ? 'Hide Tray Guides' : 'Show Tray Guides'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllBoxes((prev) => !prev)}
                    className="text-sky-300 hover:underline font-bold"
                  >
                    {showAllBoxes ? 'Target Box Only' : 'All 3 Strip Boxes'}
                  </button>
                  <span
                    className={`px-2 py-0.5 rounded font-black ${
                      (visionReport?.overallConfidence || 0.92) >= 0.70 && !isLowConfActive
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-red-500/30 text-red-300 border border-red-500/50'
                    }`}
                  >
                    Vision:{' '}
                    {Math.round(
                      ((isLowConfActive ? 0.58 : visionReport?.overallConfidence) || 0.92) * 100
                    )}
                    %
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Live Microphone Waveform + 3-Step Winning Core Flow Simulator Buttons */}
          <div className="bg-slate-900 border-2 border-slate-800 rounded-2xl p-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleMicrophone}
                  className={`px-4 py-2.5 rounded-xl font-black text-xs md:text-sm flex items-center gap-2 shadow-lg transition-all ${
                    isMicListening
                      ? 'bg-red-500 text-white ring-4 ring-red-400/40 animate-pulse'
                      : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  }`}
                >
                  {isMicListening ? (
                    <>
                      <MicOff className="w-4 h-4" />
                      <span>Mic Active (Speak Hands-Free)</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>Start Hands-Free Mic ({currentLangOption.shortName})</span>
                    </>
                  )}
                </button>

                {/* Animated Waveform Bars */}
                <div className="flex items-center gap-1 h-8 px-2.5 bg-slate-950 rounded-xl border border-slate-800">
                  {[1, 2, 3, 4, 5, 6].map((bar) => (
                    <span
                      key={bar}
                      className={`w-1.5 rounded-full transition-all ${
                        isMicListening
                          ? 'bg-emerald-400 h-6 animate-bounce'
                          : 'bg-slate-700 h-2.5'
                      }`}
                      style={{ animationDelay: `${bar * 110}ms` }}
                    />
                  ))}
                  <span className="ml-2 text-xs font-bold text-slate-300">{micStatusNote}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400">Safety Gate: 70%</span>
                <span
                  className={`px-3 py-1 rounded-xl text-xs font-black ${
                    lastConfidence >= 0.70 && !isLowConfActive
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-red-600 text-white animate-pulse'
                  }`}
                >
                  Voice Conf: {Math.round((isLowConfActive ? 0.58 : lastConfidence) * 100)}%
                </span>
              </div>
            </div>

            {/* 1-Click Patient Voice Utterance Pills */}
            <div className="mt-3 pt-3 border-t border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>
                    End-to-End Voice Flow Triggers ({currentLangOption.label}) — Speak into Mic or Click:
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {currentLangOption.samplePrompts.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    onClick={() => voiceEngine.simulateUtterance(promptText, 0.94)}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-amber-400 hover:text-slate-950 text-slate-200 border border-slate-700 text-xs font-bold transition-all"
                  >
                    “{promptText}”
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    voiceEngine.simulateUtterance('No, check the table again', 0.92)
                  }
                  className="px-3 py-1.5 rounded-xl bg-red-950/70 hover:bg-red-500 hover:text-white text-red-200 border border-red-700/60 text-xs font-bold transition-all"
                >
                  “No / Check Table Again”
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customUtteranceInput.trim()) return;
                  voiceEngine.simulateUtterance(customUtteranceInput.trim(), 0.93);
                  setCustomUtteranceInput('');
                }}
                className="mt-2.5 flex gap-2"
              >
                <input
                  type="text"
                  value={customUtteranceInput}
                  onChange={(e) => setCustomUtteranceInput(e.target.value)}
                  placeholder='Speak or type any Hinglish/Marathi phrase (e.g. "Table par konsi goli leni hai?", "Goli le liya par chakkar aa raha hai")...'
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-1 hover:bg-amber-300"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Voice</span>
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* ==================== RIGHT PANEL: SCHEDULE, VOICE LOG & WHATSAPP FEED (5 COLS) ==================== */}
        <section
          aria-label="Voice Log and Caregiver WhatsApp Preview"
          className="lg:col-span-5 flex flex-col gap-4"
        >
          {/* 1. Active Prescription Schedule with TAKEN / PENDING Tags + Symptoms + Caregiver Setup Drawer */}
          <div className="bg-slate-900 border-2 border-slate-800 rounded-2xl p-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <Pill className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-sm uppercase tracking-wider">
                  Doctor Prescription Schedule (Strict Lock)
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setCaregiverDrawerOpen((prev) => !prev)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold flex items-center gap-1 border border-slate-700"
              >
                <span>Caregiver Drawer</span>
                {caregiverDrawerOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Active Patient Symptoms Log Badge */}
            {patientSymptoms.length > 0 && (
              <div className="mb-2.5 px-3 py-2 rounded-xl bg-red-950/90 border border-red-500 flex items-center justify-between text-xs">
                <span className="font-black text-red-200">
                  🚨 Logged Patient Symptoms: {patientSymptoms.join(', ')}
                </span>
                <span className="px-2 py-0.5 rounded bg-red-600 text-white font-black text-[10px]">
                  URGENT
                </span>
              </div>
            )}

            {/* 3 Prescribed Medications List */}
            <div className="space-y-2">
              {prescriptions.map((med) => {
                const isSelected = med.id === activeMedication.id;
                const colorPillStyle =
                  med.stripColor === 'white'
                    ? 'bg-white text-slate-950 border-slate-300'
                    : med.stripColor === 'blue'
                    ? 'bg-blue-600 text-white border-blue-400'
                    : 'bg-red-600 text-white border-red-400';

                return (
                  <div
                    key={med.id}
                    onClick={() => {
                      setActiveMedId(med.id);
                      void runTabletopVisionScan(med, isLowConfActive);
                    }}
                    className={`p-2.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-slate-950 border-amber-400 shadow-md'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-black border ${colorPillStyle}`}
                      >
                        {med.stripLabel}
                      </span>
                      <div>
                        <div className="font-black text-sm text-white flex items-center gap-1.5">
                          <span>
                            {med.name} {med.dosage}
                          </span>
                          <span className="text-xs font-bold text-amber-300">
                            • {med.slot} ({med.scheduledTime})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Spoken Aliases: {med.aliases.slice(0, 5).join(', ')}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                        med.status === 'TAKEN'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                      }`}
                    >
                      {med.status}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Collapsible Caregiver Setup Drawer */}
            {caregiverDrawerOpen && (
              <form
                onSubmit={handleAddPrescription}
                className="mt-3 pt-3 border-t border-slate-800 bg-slate-950/90 p-3 rounded-xl space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-300 uppercase">
                    Add / Edit Doctor Prescription (Caregiver Mode)
                  </span>
                  <button
                    type="button"
                    onClick={() => setGuideModalOpen(true)}
                    className="text-[11px] text-sky-300 underline font-bold"
                  >
                    Open Visual Placement Wizard
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Medicine Name (e.g. Telmisartan)"
                    value={newMedName}
                    onChange={(e) => setNewMedName(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    placeholder="Dosage (e.g. 40 mg)"
                    value={newMedDosage}
                    onChange={(e) => setNewMedDosage(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newMedColor}
                    onChange={(e) => setNewMedColor(e.target.value as StripColor)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="white">White Strip (Safed)</option>
                    <option value="blue">Blue Strip (Neeli)</option>
                    <option value="red">Red Strip (Laal)</option>
                  </select>
                  <select
                    value={newMedSlot}
                    onChange={(e) => setNewMedSlot(e.target.value as DoseSlot)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="Morning">Morning (9:00 AM)</option>
                    <option value="Afternoon">Afternoon (2:00 PM)</option>
                    <option value="Night">Night (9:00 PM)</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Spoken aliases (e.g. bp goli, neeli patti)"
                    value={newMedAliases}
                    onChange={(e) => setNewMedAliases(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Med</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* 2. Real-Time 2-Way Voice Transcript with Confidence Score Badges */}
          <div className="bg-slate-900 border-2 border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col max-h-[240px]">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-sm uppercase tracking-wider">
                  Live Voice Conversation Transcript
                </h3>
              </div>
              <span className="text-[11px] font-bold text-slate-400">
                Phonetic Levenshtein Matcher
              </span>
            </div>

            <div className="overflow-y-auto space-y-2 pr-1 flex-1">
              {transcripts.map((entry) => (
                <div
                  key={entry.id}
                  className={`p-2.5 rounded-xl border text-xs ${
                    entry.speaker === 'PATIENT'
                      ? 'bg-slate-950 border-slate-700'
                      : entry.speaker === 'SAFETY_GUARD'
                      ? 'bg-red-950/60 border-red-600/60 text-red-100'
                      : 'bg-amber-400/10 border-amber-400/30 text-amber-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-black uppercase tracking-wide">
                      {entry.speaker === 'PATIENT'
                        ? '🗣️ Patient (Baba)'
                        : entry.speaker === 'SAFETY_GUARD'
                        ? '🛡️ Zero-Guess Safety Lock'
                        : '🔊 DrishtiDawa Voice'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {entry.intentTag && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px] font-bold">
                          {entry.intentTag}
                        </span>
                      )}
                      {typeof entry.confidence === 'number' && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-black text-[10px] ${
                            entry.confidence >= 0.70 && !entry.isLowConfidenceBlocked
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-red-600 text-white'
                          }`}
                        >
                          {Math.round(entry.confidence * 100)}% Conf
                        </span>
                      )}
                      <span className="text-slate-400 text-[10px]">{entry.timestamp}</span>
                    </div>
                  </div>
                  <p className="font-semibold leading-snug">{entry.text}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Realistic WhatsApp + Email Family Caregiver Notification Feed */}
          <div className="bg-[#0b141a] border-2 border-emerald-700/60 rounded-2xl overflow-hidden shadow-xl flex flex-col flex-1 min-h-[240px]">
            <div className="bg-[#202c33] px-4 py-2.5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-black">
                  <MessageSquare className="w-4 h-4 fill-current" />
                </div>
                <div>
                  <div className="text-xs font-black text-white flex items-center gap-1.5">
                    <span>WhatsApp & Email • Family Caregiver Feed (Working Son)</span>
                  </div>
                  <div className="text-[11px] text-emerald-400 font-semibold">
                    Live Dose Adherence + Urgent Side-Effect Escalation
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                {whatsappAlerts.length} Live Alerts
              </span>
            </div>

            <div className="p-3 space-y-2.5 overflow-y-auto max-h-[260px]">
              {whatsappAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`rounded-xl p-3 border text-xs shadow-md ${
                    alert.severity === 'EMERGENCY'
                      ? 'bg-red-950/90 border-red-500 text-red-100'
                      : alert.severity === 'WARNING'
                      ? 'bg-amber-950/80 border-amber-500/70 text-amber-100'
                      : 'bg-[#005c4b] border-emerald-500/40 text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-black text-sm">{alert.title}</span>
                    <span className="text-[10px] opacity-80 font-mono">{alert.timestamp}</span>
                  </div>
                  {alert.medicationName && (
                    <div className="text-[11px] font-bold text-amber-300 mb-1">
                      Pill: {alert.medicationName}{' '}
                      {alert.confidenceBadge ? `• ${alert.confidenceBadge}` : ''}
                    </div>
                  )}
                  {alert.patientQuote && (
                    <div className="text-[11px] italic bg-black/25 px-2 py-1 rounded mb-1">
                      Baba spoke: {alert.patientQuote}
                    </div>
                  )}
                  <p className="text-xs leading-relaxed opacity-95 mb-2">{alert.body}</p>

                  {/* Real External Dispatch Buttons (WhatsApp wa.me + Fallback Email mailto:) */}
                  <div className="flex items-center gap-2 pt-1.5 border-t border-white/15">
                    {alert.whatsappDeepLink && (
                      <a
                        href={alert.whatsappDeepLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-[11px] flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Send Real WhatsApp</span>
                      </a>
                    )}
                    {alert.emailFallbackLink && (
                      <a
                        href={alert.emailFallbackLink}
                        className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-amber-300 border border-amber-400/40 font-bold text-[11px] flex items-center gap-1"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Unread? Escalate via Email</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* ==================== BOTTOM SIMULATION TOOLBAR (FOR JUDGES) ==================== */}
      <footer
        aria-label="Hackathon Judge Simulation Toolbar"
        className="fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur border-t-2 border-amber-400/60 px-4 py-2.5 shadow-2xl"
      >
        <div className="max-w-[1620px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black text-xs uppercase">
              3-Step Core Flow & Safety Toolbar
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Step 1: Trigger 2:00 PM Wake-Up Alarm */}
            <button
              type="button"
              onClick={() => void handleTrigger2PmAlarm()}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md transition-all"
            >
              <BellRing className="w-4 h-4" />
              <span>Step 1: Trigger 2:00 PM Wake-Up Alarm</span>
            </button>

            {/* Step 2: Ask Which Strip on Table */}
            <button
              type="button"
              onClick={() =>
                voiceEngine.simulateUtterance('Table par konsi goli leni hai?', 0.95)
              }
              className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md transition-all"
            >
              <Camera className="w-4 h-4" />
              <span>Step 2: "Table par konsi goli leni hai?"</span>
            </button>

            {/* Step 3: Dose Taken + Feeling Dizzy */}
            <button
              type="button"
              onClick={() =>
                voiceEngine.simulateUtterance(
                  'Goli le liya, par thoda chakkar aa raha hai',
                  0.95
                )
              }
              className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md transition-all"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Step 3: "Goli le liya, par chakkar aa raha hai"</span>
            </button>

            {/* Toggle Noisy Room (<70% Conf) */}
            <button
              type="button"
              onClick={handleToggleNoisyRoom}
              className={`px-3 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 border-2 transition-all ${
                noisyRoomSimulated
                  ? 'bg-red-600 text-white border-amber-300 ring-2 ring-red-400'
                  : 'bg-slate-950 text-amber-300 border-amber-400/60 hover:bg-slate-800'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {noisyRoomSimulated ? 'Noisy Room ON (<70%)' : 'Noisy Room (<70% Conf)'}
              </span>
            </button>

            {/* Toggle Slurred / Confused Speech (<70% Safety Yes/No Lock) */}
            <button
              type="button"
              onClick={handleToggleSlurredSpeech}
              className={`px-3 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 border-2 transition-all ${
                slurredSpeechSimulated
                  ? 'bg-purple-600 text-white border-amber-300'
                  : 'bg-slate-950 text-purple-300 border-purple-400/50 hover:bg-slate-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {slurredSpeechSimulated ? 'Slurred Lock ON' : 'Slurred Speech Lock'}
              </span>
            </button>

            {/* Reset Demo */}
            <button
              type="button"
              onClick={handleResetDemo}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-xs flex items-center gap-1 border border-slate-600"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
