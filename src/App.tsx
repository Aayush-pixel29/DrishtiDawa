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
  Keyboard,
  Send,
  ScanLine,
  RefreshCw,
  ClipboardList,
  Sliders,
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
  inspectLiveFrameQuality,
  peekLiveStripText,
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
  parseCourseDurationSpeech,
  cleanSpokenTranscript,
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
import { AnimatedWelcome } from './components/AnimatedWelcome';
import { CarePlanTab } from './components/CarePlanTab';
import {
  StoredCareSession,
  loadSavedCareSessionsSync,
  saveCareSessionToDb,
  deleteCareSessionFromDb,
  dispatchLiveMobilePush,
} from './engines/careDatabase';

type AppStage =
  | 'WELCOME'
  | 'SETUP_WHO'
  | 'SETUP_CONDITION'
  | 'SETUP_CONTACT'
  | 'SCAN_SHOW_STRIP'
  | 'SCAN_CONFIRM_PILL'
  | 'SCAN_NICKNAME'
  | 'SCAN_DURATION'
  | 'SCAN_ASK_TIME'
  | 'SCAN_ASK_MORE'
  | 'PATIENT_HOME';

type BottomTab = 'COMPANION' | 'SETUP' | 'CARE_PLAN';

const STORAGE_PROFILE = 'drishti_profile_v7';
const STORAGE_MEDS = 'drishti_meds_v7';

const EMPTY_PROFILE: CaregiverProfile = {
  caregiverName: '',
  caregiverRelation: '',
  patientRelation: 'Grandfather',
  patientCondition: '',
  caregiverPhone: '',
  caregiverEmail: '',
};

export default function App() {
  const [stage, setStage] = useState<AppStage>('WELCOME');
  const [activeTab, setActiveTab] = useState<BottomTab>('SETUP');
  const [singleSectionEdit, setSingleSectionEdit] = useState<boolean>(false);
  const [nurseLang, setNurseLang] = useState<SupportedLanguage>('en-IN');
  const [voiceState, setVoiceState] = useState<'IDLE' | 'LISTENING' | 'SPEAKING'>('IDLE');
  const [liveCaption, setLiveCaption] = useState<string>('');
  const [aiMessage, setAiMessage] = useState<string>(
    'Tap Start Fresh to begin your voice-guided Home Nurse setup.'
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
    return EMPTY_PROFILE;
  });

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
  const [replacingMedId, setReplacingMedId] = useState<string | null>(null);
  const [ocrEvidenceNote, setOcrEvidenceNote] = useState<string>('');
  const [liveOcrPreview, setLiveOcrPreview] = useState<string>('');
  const [savedSessions, setSavedSessions] = useState<StoredCareSession[]>(() =>
    loadSavedCareSessionsSync()
  );
  const [sessionId, setSessionId] = useState<string>(() => `sess-${Date.now()}`);
  const [focusCoachText, setFocusCoachText] = useState<string>('Hold printed side ~20 cm from camera');
  const [focusReady, setFocusReady] = useState<boolean>(false);
  const [activeMedId, setActiveMedId] = useState<string>(() => prescriptions[0]?.id || '');
  const [alerts, setAlerts] = useState<WhatsAppAlertMessage[]>([]);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [lastConfidence, setLastConfidence] = useState<number>(0.94);
  const [simNoisy, setSimNoisy] = useState<boolean>(false);
  const [sampleDataUrl, setSampleDataUrl] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stageRef = useRef<AppStage>(stage);
  const voiceStateRef = useRef<'IDLE' | 'LISTENING' | 'SPEAKING'>(voiceState);
  const singleEditRef = useRef<boolean>(singleSectionEdit);
  const langRef = useRef<SupportedLanguage>(nurseLang);
  const profileRef = useRef<CaregiverProfile>(profile);
  const pendingMedRef = useRef<PrescriptionItem | null>(pendingMedDraft);
  const replacingMedIdRef = useRef<string | null>(replacingMedId);
  const prescriptionsRef = useRef<PrescriptionItem[]>(prescriptions);
  const activeMedIdRef = useRef<string>(activeMedId);
  const pendingConfirmRef = useRef<{ medId: string } | null>(null);
  const isScanningRef = useRef<boolean>(false);
  const livePeekTextRef = useRef<string>('');
  const simNoisyRef = useRef<boolean>(false);

  useEffect(() => {
    void warmUpOcr().catch(() => {});
  }, []);

  useEffect(() => {
    stageRef.current = stage;
    if (stage === 'SETUP_WHO') voiceEngine.setExpectedVocabulary(VOCAB_IDENTITY);
    else if (stage === 'SETUP_CONDITION') voiceEngine.setExpectedVocabulary(VOCAB_CONDITIONS);
    else if (stage === 'SETUP_CONTACT') voiceEngine.setExpectedVocabulary(VOCAB_CONTACT);
    else voiceEngine.setExpectedVocabulary([]);
  }, [stage]);

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    singleEditRef.current = singleSectionEdit;
  }, [singleSectionEdit]);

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
    replacingMedIdRef.current = replacingMedId;
  }, [replacingMedId]);

  useEffect(() => {
    prescriptionsRef.current = prescriptions;
    try {
      localStorage.setItem(STORAGE_MEDS, JSON.stringify(prescriptions));
    } catch {
      // ignore
    }
    if (profile.caregiverName || prescriptions.length > 0) {
      const sess: StoredCareSession = {
        id: sessionId,
        updatedAtIso: new Date().toISOString(),
        profile,
        prescriptions,
        alerts,
      };
      void saveCareSessionToDb(sess).then(() => {
        setSavedSessions(loadSavedCareSessionsSync());
      });
    }
  }, [prescriptions, profile, alerts, sessionId]);

  useEffect(() => {
    activeMedIdRef.current = activeMedId;
  }, [activeMedId]);

  const activeMed = prescriptions.find((p) => p.id === activeMedId) || prescriptions[0] || null;

  const bindVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current) {
      if (el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
      }
      el.play().catch(() => {});
    }
  }, []);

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
          width: { ideal: 1280 },
          height: { ideal: 720 },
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

  const needsCamera =
    stage !== 'WELCOME' &&
    ((activeTab === 'COMPANION' && stage === 'PATIENT_HOME') ||
      (activeTab === 'SETUP' &&
        (stage === 'SCAN_SHOW_STRIP' ||
          stage === 'SCAN_CONFIRM_PILL' ||
          stage === 'SCAN_NICKNAME' ||
          stage === 'SCAN_DURATION' ||
          stage === 'SCAN_ASK_TIME' ||
          stage === 'SCAN_ASK_MORE')));

  useEffect(() => {
    if (needsCamera) {
      void ensureCameraOpen();
    }
  }, [needsCamera, ensureCameraOpen]);

  const grabBestFrame = useCallback(async (): Promise<{
    canvas: HTMLCanvasElement;
    brightness: number;
  } | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    if (videoRef.current && videoRef.current.readyState >= 2) {
      const { brightness } = await captureSharpestFrame(videoRef.current, canvas, 5, 90);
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
      const alertObj: WhatsAppAlertMessage = {
        id: `al-${Date.now()}`,
        timestamp: now,
        severity,
        title,
        body,
        patientQuote: quote,
        ...links,
      };
      setAlerts((prev) => [alertObj, ...prev]);
      // Dispatch real-time background push notification via ntfy.sh + Web Notification API
      void dispatchLiveMobilePush(p, alertObj);
    },
    []
  );

  // Camera + Voice Simultaneous Enrollment: merges background peek OCR + fresh 3-pass OCR + spoken name!
  const runCameraFirstEnrollScan = useCallback(
    async (spokenHint = '') => {
      if (isScanningRef.current) return;
      const frame = await grabBestFrame();
      if (!frame) return;

      isScanningRef.current = true;
      setIsScanning(true);
      setOcrEvidenceNote('Reading small print & checking drug details…');

      const [ocrRes, visual] = await Promise.all([
        readLabel(frame.canvas, frame.brightness),
        Promise.resolve(extractVisualSignatureFromCanvas(frame.canvas)),
      ]);

      // Combine live background peek text + fresh 3-pass OCR text so words seen a moment earlier are kept!
      const combinedOcrText = `${livePeekTextRef.current}\n${ocrRes.text}`.trim();
      let id = identifyFromLabel(combinedOcrText, spokenHint, ocrRes.trustedWords);
      id = await refineUnknownSaltsOnline(id);

      const hasReadableId = Boolean(id.brandName || id.salts.length > 0);
      const fallbackParsed = spokenHint ? parseCaregiverTeachSpeech(spokenHint) : null;
      const resolvedName =
        id.brandName ||
        id.salts[0]?.name ||
        (spokenHint ? fallbackParsed?.name : '') ||
        `${visual.stripLabel} Medicine`;
      const resolvedDosage =
        id.salts[0]?.strength || (spokenHint ? fallbackParsed?.dosage : '') || '';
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
        `${combinedOcrText} ${id.salts.map((s) => s.name).join(' ')}`
      );

      setPendingMedDraft({ ...draft, courseDays: 7, daysCompleted: 0, pillsRemaining: 7 });
      setOcrEvidenceNote(id.evidence[0] || `Captured ${visual.visualSignature.dominantColorLabel}`);
      livePeekTextRef.current = '';
      setLiveOcrPreview('');
      isScanningRef.current = false;
      setIsScanning(false);
      setStage('SCAN_CONFIRM_PILL');
      setLiveCaption('');

      const lang = langRef.current;
      await say(
        nurseSay(lang, 'CONFIRM_PILL', {
          medName: `${resolvedName}${resolvedDosage ? ` ${resolvedDosage}` : ''}`,
          medSalt: resolvedSalts || undefined,
          medColor: visual.visualSignature.dominantColorLabel,
          medPurpose:
            hasReadableId && id.primaryClass !== 'UNKNOWN'
              ? lang === 'hi-IN'
                ? id.purposeHi
                : id.purposeEn
              : hasReadableId && id.evidence.some((e) => e.includes('OpenFDA'))
              ? id.purposeEn
              : undefined,
        }),
        lang
      );
    },
    [grabBestFrame, say]
  );

  // Continuous Simultaneous Background Camera Reader (cycles 0°, 90°, 270° WHILE you speak, without jumping away or interrupting your mic!)
  useEffect(() => {
    if (stage !== 'SCAN_SHOW_STRIP' || activeTab !== 'SETUP' || !cameraReady) return;
    const timer = setInterval(async () => {
      if (isScanningRef.current || !videoRef.current) return;
      const q = inspectLiveFrameQuality(videoRef.current);
      setFocusReady(q.ready);
      setFocusCoachText(langRef.current === 'hi-IN' ? q.hintHi : q.hintEn);

      if (q.ready) {
        const peekText = await peekLiveStripText(videoRef.current);
        if (peekText) {
          livePeekTextRef.current = `${livePeekTextRef.current} ${peekText}`.slice(-900).trim();
          const quickId = identifyFromLabel(livePeekTextRef.current);
          const foundLabel = quickId.brandName || quickId.salts[0]?.name;
          if (foundLabel) {
            const saltSummary = quickId.salts
              .map((s) => `${s.name}${s.strength ? ` ${s.strength}` : ''}`)
              .join(' + ');
            setLiveOcrPreview(
              `${foundLabel}${saltSummary && saltSummary !== foundLabel ? ` (${saltSummary})` : ''} — ${quickId.purposeEn}`
            );
          }
        }
      }
    }, 1150);
    return () => clearInterval(timer);
  }, [stage, activeTab, cameraReady]);

  const handleRetryEnrollScan = useCallback(async () => {
    setPendingMedDraft(null);
    setOcrEvidenceNote('');
    setActiveTab('SETUP');
    setStage('SCAN_SHOW_STRIP');
    const lang = langRef.current;
    await say(
      lang === 'hi-IN'
        ? 'ठीक है, फिर से स्कैन करते हैं। पत्ते के छोटे अक्षरों वाला हिस्सा कैमरे से लगभग 20 सेमी दूर सीधा रखें।'
        : 'Okay, let us scan again. Hold the printed side of the strip steady ~20 cm from the camera.',
      lang
    );
  }, [say]);

  const handleConfirmPillMoveToNickname = useCallback(async () => {
    const draft = pendingMedRef.current;
    if (!draft) return;
    setStage('SCAN_NICKNAME');
    setLiveCaption('');
    const lang = langRef.current;
    await say(
      nurseSay(lang, 'ASK_NICKNAME', {
        patientRelation: profileRef.current.patientRelation,
        medName: draft.name,
      }),
      lang
    );
  }, [say]);

  const handleSetCourseDuration = useCallback(
    async (days: number) => {
      const draft = pendingMedRef.current;
      if (!draft) return;
      const updated: PrescriptionItem = {
        ...draft,
        courseDays: days,
        daysCompleted: 0,
        pillsRemaining: days,
      };
      setPendingMedDraft(updated);
      setStage('SCAN_ASK_TIME');
      setLiveCaption('');
      const lang = langRef.current;
      await say(
        nurseSay(lang, 'ASK_TIME', {
          patientRelation: profileRef.current.patientRelation,
          medName: updated.name,
          nickname: updated.elderNickname,
        }),
        lang
      );
    },
    [say]
  );

  // Verify medicine held in front of Elder's camera OR explain ANY unknown strip
  const verifyMedicineInCamera = useCallback(
    async (explainAnyUnknown = false) => {
      if (isScanningRef.current) return;
      const meds = prescriptionsRef.current;
      const target = meds.find((m) => m.id === activeMedIdRef.current) || meds[0] || null;
      const frame = await grabBestFrame();
      if (!frame) return;

      isScanningRef.current = true;
      setIsScanning(true);
      setStatusBannerTone('VERIFY');
      const lang = langRef.current;

      if (explainAnyUnknown || !target) {
        const ocrRes = await readLabel(frame.canvas, frame.brightness);
        let id = identifyFromLabel(ocrRes.text, '', ocrRes.trustedWords);
        id = await refineUnknownSaltsOnline(id);
        isScanningRef.current = false;
        setIsScanning(false);
        setLastConfidence(id.confidence);

        const desc = describeIdentification(id, lang);
        if (!desc) {
          setStatusBannerTone('ALERT');
          await say(
            lang === 'hi-IN'
              ? 'पत्ते के छोटे अक्षर साफ़ नहीं दिखे। कृपया रोशनी में कैमरे से 20 सेमी दूर सीधा रखकर "फिर से" बोलें।'
              : 'I could not read the tiny print clearly. Hold the printed side ~20 cm from the camera in good light and say Retry.',
            lang
          );
          return;
        }
        setStatusBannerTone('SUCCESS');
        await say(desc, lang);
        return;
      }

      const verdict = await verifyHeldStripAgainstTarget(frame.canvas, target, meds, lang);
      isScanningRef.current = false;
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

  const triggerScheduledReminder = useCallback(
    async (medId?: string) => {
      const p = profileRef.current;
      const meds = prescriptionsRef.current;
      const med =
        (medId ? meds.find((m) => m.id === medId) : undefined) ||
        meds.find((m) => m.status === 'PENDING') ||
        meds[0];
      if (!med) {
        setActiveTab('SETUP');
        setStage('SCAN_SHOW_STRIP');
        await say(
          nurseSay(langRef.current, 'ASK_SCAN_STRIP', {
            caregiverName: p.caregiverName,
            patientRelation: p.patientRelation,
          })
        );
        return;
      }

      setActiveMedId(med.id);
      setStatusBannerTone('VERIFY');
      voiceEngine.playChime(false);

      const lang = langRef.current;
      const msg = nurseSay(lang, 'REMINDER', {
        patientRelation: p.patientRelation || 'Grandfather',
        medName: `${med.name} ${med.dosage}`.trim(),
        medColor: med.stripLabel,
        medTime: med.scheduledTime,
        nickname: med.elderNickname,
      });
      await say(msg, lang, true);
    },
    [say]
  );

  // ==================== TRILINGUAL HOME NURSE CONVERSATION BRAIN ====================
  const processUserUtterance = useCallback(
    async (rawText: string, confidence = 0.94) => {
      const text = rawText.trim();
      // Ignore tiny 1-2 character noise bursts so setup never rushes ahead prematurely
      if (text.length < 2) return;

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
        setLiveCaption('');
        if (singleEditRef.current) {
          setSingleSectionEdit(false);
          setActiveTab('CARE_PLAN');
          setStage('PATIENT_HOME');
          await say(`Updated caregiver to ${parsed.caregiverName} for ${parsed.patientRelation}.`, detectedLang, false);
          return;
        }
        setStage('SETUP_CONDITION');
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
        const mergedCondition =
          singleEditRef.current || !p.patientCondition
            ? condition
            : `${p.patientCondition}, ${condition}`;
        setProfile((prev) => ({ ...prev, patientCondition: mergedCondition }));
        setLiveCaption('');
        if (singleEditRef.current) {
          setSingleSectionEdit(false);
          setActiveTab('CARE_PLAN');
          setStage('PATIENT_HOME');
          await say(`Updated health conditions to ${mergedCondition}.`, detectedLang, false);
          return;
        }
        setStage('SETUP_CONTACT');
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
        const contact = parseContactSpeech(text, p.caregiverName);
        const foundPhone = contact.formattedPhone || contact.phone || (singleEditRef.current ? '' : p.caregiverPhone);
        const foundEmail = contact.email || (singleEditRef.current ? '' : p.caregiverEmail);

        if (!foundPhone && !foundEmail) {
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? 'फ़ोन नंबर या जीमेल साफ़ सुनाई नहीं दिया। कृपया 10 अंकों का नंबर धीरे बोलें, या कीबोर्ड से टाइप करें।'
              : 'I did not catch your phone number or Gmail clearly. Say the 10 digits slowly, or tap the keyboard icon.',
            detectedLang
          );
          return;
        }

        voiceEngine.setPatienceMs(1200);
        setProfile((prev) => ({
          ...prev,
          caregiverPhone: foundPhone || prev.caregiverPhone,
          caregiverEmail: foundEmail || prev.caregiverEmail,
        }));
        setLiveCaption('');
        if (singleEditRef.current) {
          setSingleSectionEdit(false);
          setActiveTab('CARE_PLAN');
          setStage('PATIENT_HOME');
          await say('Updated your alert contact details.', detectedLang, false);
          return;
        }
        setStage('SCAN_SHOW_STRIP');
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

      if (currentStage === 'SCAN_CONFIRM_PILL') {
        const lower = text.toLowerCase();
        setLiveCaption('');

        if (
          /\b(retry|again|rescan|re-scan|dobara|phir se|galat|wrong|nahi|no|nako)\b/i.test(lower) &&
          lower.split(/\s+/).length <= 4
        ) {
          await handleRetryEnrollScan();
          return;
        }

        if (
          /\b(yes|correct|right|haan|ha|sahi|ok|okay|ho|barobar|theek)\b/i.test(lower) ||
          /(हाँ|सही|ठीक|हो|बरोबर)/.test(text)
        ) {
          // Never trap user in a retry loop! If they confirm Yes, move forward to Nickname.
          await handleConfirmPillMoveToNickname();
          return;
        }

        // User spoke the medicine name to override/correct OCR
        let correctedId = identifyFromLabel(pendingMedRef.current?.ocrKeywords.join(' ') || '', text);
        correctedId = await refineUnknownSaltsOnline(correctedId);
        const parsedSpoken = parseCaregiverTeachSpeech(text);
        const newName = correctedId.brandName || correctedId.salts[0]?.name || parsedSpoken.name;
        const newDosage = correctedId.salts[0]?.strength || parsedSpoken.dosage || '';
        const newSalts = correctedId.salts
          .map((s) => `${s.name}${s.strength ? ` ${s.strength}` : ''}`)
          .join(' + ');

        if (pendingMedRef.current) {
          const updated: PrescriptionItem = {
            ...pendingMedRef.current,
            name: newName,
            dosage: newDosage,
            purpose:
              correctedId.primaryClass !== 'UNKNOWN' || correctedId.evidence.some((e) => e.includes('OpenFDA'))
                ? correctedId.purposeEn
                : parsedSpoken.purpose,
            aliases: Array.from(
              new Set([
                ...pendingMedRef.current.aliases,
                newName.toLowerCase(),
                ...correctedId.salts.map((s) => s.name.toLowerCase()),
              ])
            ),
            ocrKeywords: Array.from(
              new Set([
                ...pendingMedRef.current.ocrKeywords,
                newName.toUpperCase(),
                ...correctedId.salts.map((s) => s.name.toUpperCase()),
              ])
            ),
          };
          setPendingMedDraft(updated);
          await say(
            nurseSay(detectedLang, 'CONFIRM_PILL', {
              medName: `${newName}${newDosage ? ` ${newDosage}` : ''}`,
              medSalt: newSalts || undefined,
              medColor: updated.visualSignature?.dominantColorLabel || updated.stripLabel,
              medPurpose:
                detectedLang === 'hi-IN' && correctedId.primaryClass !== 'UNKNOWN'
                  ? correctedId.purposeHi
                  : updated.purpose,
            }),
            detectedLang
          );
        }
        return;
      }

      if (currentStage === 'SCAN_NICKNAME') {
        const cleanedNick = cleanSpokenTranscript(text);
        const skipNick = /\b(skip|none|no|nothing|rehne do)\b/i.test(cleanedNick.toLowerCase());
        if (pendingMedRef.current) {
          const nick = skipNick ? undefined : cleanedNick;
          const updated: PrescriptionItem = {
            ...pendingMedRef.current,
            elderNickname: nick,
            aliases: nick
              ? Array.from(new Set([...pendingMedRef.current.aliases, nick.toLowerCase()]))
              : pendingMedRef.current.aliases,
          };
          setPendingMedDraft(updated);
          setStage('SCAN_DURATION');
          setLiveCaption('');
          await say(nurseSay(detectedLang, 'ASK_DURATION'), detectedLang);
        }
        return;
      }

      if (currentStage === 'SCAN_DURATION') {
        const days = parseCourseDurationSpeech(text);
        await handleSetCourseDuration(days);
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
          const replaceId = replacingMedIdRef.current;
          setPrescriptions((prev) =>
            replaceId
              ? prev.map((m) => (m.id === replaceId ? { ...finalized, id: replaceId } : m))
              : [finalized, ...prev]
          );
          setReplacingMedId(null);
          setActiveMedId(replaceId || finalized.id);
          setPendingMedDraft(null);
          setStage('SCAN_ASK_MORE');
          setLiveCaption('');
          await say(
            nurseSay(detectedLang, 'ASK_MORE', {
              medName: finalized.elderNickname || finalized.name,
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
            nurseSay(detectedLang, 'ASK_SCAN_STRIP', {
              caregiverName: p.caregiverName,
              patientRelation: p.patientRelation,
            }),
            detectedLang
          );
        } else {
          setActiveTab('COMPANION');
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
          const marked = passesZeroGuessSafety(confidence);
          if (marked) {
            setPrescriptions((prev) =>
              prev.map((m) =>
                m.id === med.id
                  ? {
                      ...m,
                      status: 'TAKEN',
                      daysCompleted: Math.min(m.courseDays || 7, (m.daysCompleted || 0) + 1),
                    }
                  : m
              )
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
                ? `ठीक है। ${pm.elderNickname || pm.name} की एक गोली पानी के साथ लीजिए, और लेने के बाद "गोली ले ली" बोलिए।`
                : `Okay. Take one tablet of ${pm.elderNickname || pm.name} with water, then say "I took it".`,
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
            prev.map((m) =>
              m.id === med.id
                ? {
                    ...m,
                    status: 'TAKEN',
                    daysCompleted: Math.min(m.courseDays || 7, (m.daysCompleted || 0) + 1),
                  }
                : m
            )
          );
          setStatusBannerTone('SUCCESS');
          const cg = p.caregiverName || 'your family';
          await say(
            detectedLang === 'hi-IN'
              ? `बहुत बढ़िया! ${med.name} दर्ज हो गई है और ${cg} को सूचना भेज दी गई है।`
              : `Great! I have marked ${med.name} as taken and notified ${cg}.`,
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
          /\b(check|verify|retry|again|rescan|dobara|phir se|show|ready|okay|ok|see|dekho|batao|scan)\b/i.test(
            text.toLowerCase()
          ) ||
          /(चेक|देखो|बताओ|कौन सी|स्कैन|फिर से|दोबारा)/.test(text)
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
              ? 'ठीक है, यह गोली मत लीजिए। सही पत्ता कैमरे के सामने दिखाकर "फिर से चेक" बोलिए।'
              : 'Okay, do not take that tablet. Hold the right strip in front of the camera and say Retry or Check.',
            detectedLang
          );
          return;
        }

        await say(
          detectedLang === 'hi-IN'
            ? 'पत्ता कैमरे में दिखाकर "चेक" या "फिर से" बोलिए, या लेने के बाद "गोली ले ली" बोलिए।'
            : 'Hold your medicine strip in front of the camera and say "Check" or "Retry", or say "I took it".',
          detectedLang
        );
      }
    },
    [
      dispatchCaregiverAlert,
      handleConfirmPillMoveToNickname,
      handleRetryEnrollScan,
      handleSetCourseDuration,
      runCameraFirstEnrollScan,
      say,
      verifyMedicineInCamera,
    ]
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
      // ignore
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

  // Start Fresh Setup (creates a new database session ID and clears current form cleanly!)
  const handleStartFreshSetup = async () => {
    voiceEngine.stopListening();
    window.speechSynthesis?.cancel();
    localStorage.removeItem(STORAGE_PROFILE);
    localStorage.removeItem(STORAGE_MEDS);
    setSessionId(`sess-${Date.now()}`);
    setProfile(EMPTY_PROFILE);
    setPrescriptions([]);
    setPendingMedDraft(null);
    setReplacingMedId(null);
    setSingleSectionEdit(false);
    setAlerts([]);
    setLiveCaption('');
    setActiveTab('SETUP');
    setStage('SETUP_WHO');
    await say(nurseSay(nurseLang, 'WELCOME_Q1'), nurseLang);
  };

  const handleLoadSavedSession = async (sess: StoredCareSession) => {
    setSessionId(sess.id);
    setProfile(sess.profile);
    setPrescriptions(sess.prescriptions);
    setAlerts(sess.alerts || []);
    setActiveMedId(sess.prescriptions[0]?.id || '');
    setActiveTab('COMPANION');
    setStage('PATIENT_HOME');
  };

  const handleDeleteSavedSession = async (id: string) => {
    const rem = await deleteCareSessionFromDb(id);
    setSavedSessions(rem);
  };

  const handleOpenExistingCompanion = async () => {
    setActiveTab('COMPANION');
    setStage('PATIENT_HOME');
    await triggerScheduledReminder();
  };

  // Individual Section Edit/Retry from Care Plan Tab
  const handleEditSectionFromCarePlan = async (section: 'WHO' | 'CONDITION' | 'CONTACT' | 'ADD_MED') => {
    setActiveTab('SETUP');
    setLiveCaption('');
    if (section === 'ADD_MED') {
      setSingleSectionEdit(false);
      setReplacingMedId(null);
      setPendingMedDraft(null);
      setStage('SCAN_SHOW_STRIP');
      await say(
        nurseSay(langRef.current, 'ASK_SCAN_STRIP', {
          caregiverName: profileRef.current.caregiverName,
          patientRelation: profileRef.current.patientRelation,
        }),
        langRef.current
      );
      return;
    }
    setSingleSectionEdit(true);
    if (section === 'WHO') {
      setStage('SETUP_WHO');
      await say(nurseSay(langRef.current, 'WELCOME_Q1'), langRef.current);
    } else if (section === 'CONDITION') {
      setStage('SETUP_CONDITION');
      await say(
        nurseSay(langRef.current, 'ASK_CONDITION', {
          caregiverName: profileRef.current.caregiverName,
          patientRelation: profileRef.current.patientRelation,
        }),
        langRef.current
      );
    } else {
      setStage('SETUP_CONTACT');
      await say(
        nurseSay(langRef.current, 'ASK_CONTACT', {
          caregiverName: profileRef.current.caregiverName,
          patientRelation: profileRef.current.patientRelation,
        }),
        langRef.current
      );
    }
  };

  const handleOrbTap = () => {
    if (voiceState === 'SPEAKING') {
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
      <div className="w-full sm:max-w-[420px] min-h-screen sm:min-h-[820px] sm:max-h-[880px] bg-slate-900 sm:rounded-[40px] sm:border-[6px] sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden relative">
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
                {stage === 'WELCOME'
                  ? 'Personal Voice & Vision Nurse'
                  : activeTab === 'COMPANION'
                  ? `${profile.patientRelation || 'Elder'} Companion`
                  : activeTab === 'CARE_PLAN'
                  ? 'Care Plan & Course History'
                  : 'Voice & Vision Setup'}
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
                onClick={() => {
                  voiceEngine.stopListening();
                  window.speechSynthesis?.cancel();
                  setStage('WELCOME');
                }}
                title="Home / Welcome"
                className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        <canvas ref={canvasRef} className="hidden" />

        {/* ==================== MAIN SCREEN BODY ==================== */}
        <main className="flex-1 flex flex-col justify-between p-4 overflow-y-auto gap-3">
          {/* ---------- 0. PLAIN WELL-ARRANGED WELCOME SCREEN ---------- */}
          {stage === 'WELCOME' && (
            <AnimatedWelcome
              hasSavedProfile={hasSavedProfile}
              savedPatientRelation={profile.patientRelation}
              savedCaregiverName={profile.caregiverName}
              savedMedCount={prescriptions.length}
              savedSessions={savedSessions}
              onStartFreshSetup={() => void handleStartFreshSetup()}
              onOpenExistingCompanion={() => void handleOpenExistingCompanion()}
              onLoadSession={(sess) => void handleLoadSavedSession(sess)}
              onDeleteSession={(id) => void handleDeleteSavedSession(id)}
              onTestVisionFirst={() => {
                setActiveTab('SETUP');
                setStage('SCAN_SHOW_STRIP');
                void say(
                  nurseSay(nurseLang, 'ASK_SCAN_STRIP', {
                    caregiverName: profile.caregiverName || 'friend',
                    patientRelation: profile.patientRelation || 'Grandfather',
                  }),
                  nurseLang
                );
              }}
            />
          )}

          {/* ---------- TAB 3: CARE PLAN, COURSES & HISTORY ---------- */}
          {stage !== 'WELCOME' && activeTab === 'CARE_PLAN' && (
            <CarePlanTab
              profile={profile}
              prescriptions={prescriptions}
              alerts={alerts}
              onEditSection={(sec) => void handleEditSectionFromCarePlan(sec)}
              onRescanMedicine={(medId) => {
                setReplacingMedId(medId);
                void handleRetryEnrollScan();
              }}
              onExtendCourse={(medId, extraDays) => {
                setPrescriptions((prev) =>
                  prev.map((m) =>
                    m.id === medId
                      ? {
                          ...m,
                          courseDays: (m.courseDays || 7) + extraDays,
                          pillsRemaining: (m.pillsRemaining || 7) + extraDays,
                          status: 'PENDING',
                        }
                      : m
                  )
                );
              }}
              onDeleteMedicine={(medId) => {
                setPrescriptions((prev) => prev.filter((m) => m.id !== medId));
              }}
              onClearAlerts={() => setAlerts([])}
              onSendTestAlert={() => {
                dispatchCaregiverAlert(
                  'SUCCESS',
                  `🔔 Live Test Alert for ${profile.caregiverName || 'Caregiver'}`,
                  `Real-time mobile push (ntfy.sh), WhatsApp (${profile.caregiverPhone || 'unset'}), and Gmail (${profile.caregiverEmail || 'unset'}) connected!`
                );
              }}
            />
          )}

          {/* ---------- TAB 2: VOICE SETUP & CAMERA ENROLLMENT ---------- */}
          {stage !== 'WELCOME' && activeTab === 'SETUP' && (
            <>
              {(stage === 'SETUP_WHO' || stage === 'SETUP_CONDITION' || stage === 'SETUP_CONTACT') && (
                <div className="flex-1 flex flex-col justify-between gap-3.5">
                  {/* Step Pills (tap any to jump/retry that section!) */}
                  <div className="flex items-center justify-center gap-1.5 text-[10px] font-black">
                    {(
                      [
                        ['SETUP_WHO', '1. Who'],
                        ['SETUP_CONDITION', '2. Health'],
                        ['SETUP_CONTACT', '3. Contact'],
                      ] as const
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStage(st)}
                        className={`px-2.5 py-1 rounded-full ${
                          stage === st
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="bg-slate-950 border border-amber-400/40 rounded-3xl p-4 shadow-lg space-y-1.5">
                    <div className="flex items-center gap-2 text-amber-400 text-xs font-black uppercase">
                      <Volume2 className="w-4 h-4" />
                      <span>DrishtiDawa Home Nurse</span>
                    </div>
                    <p className="text-base font-bold text-white leading-snug">{aiMessage}</p>
                  </div>

                  <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-amber-400" /> Setup by
                      </span>
                      <span className="font-bold text-white">
                        {profile.caregiverName
                          ? `${profile.caregiverName} → ${profile.patientRelation}`
                          : 'Listening…'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                      <span className="text-slate-400 flex items-center gap-1.5">
                        <HeartPulse className="w-3.5 h-3.5 text-red-400" /> Condition
                      </span>
                      <span className="font-bold text-white text-right max-w-[190px] truncate">
                        {profile.patientCondition || (stage === 'SETUP_CONDITION' ? 'Listening…' : '—')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                      <span className="text-slate-400 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-emerald-400" /> Contact
                      </span>
                      <span className="font-bold text-emerald-300 text-right max-w-[190px] truncate">
                        {profile.caregiverPhone || profile.caregiverEmail
                          ? `${profile.caregiverPhone} ${profile.caregiverEmail}`.trim()
                          : stage === 'SETUP_CONTACT'
                          ? 'Listening…'
                          : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-2 pb-1">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleOrbTap}
                        className={`w-15 h-15 p-4 rounded-full flex items-center justify-center transition-all ${
                          voiceState === 'LISTENING'
                            ? 'bg-emerald-500 text-slate-950 shadow-[0_0_28px_rgba(16,185,129,0.5)] animate-pulse'
                            : 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                        }`}
                      >
                        <Mic className="w-6 h-6" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowTypeInput((p) => !p)}
                        className="p-3 rounded-full bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-700"
                        title="Type instead"
                      >
                        <Keyboard className="w-5 h-5" />
                      </button>
                    </div>

                    <p className="text-xs text-center font-semibold text-emerald-300 min-h-[18px]">
                      {liveCaption ? `“${liveCaption}”` : 'Speak in Hindi, English, or Marathi…'}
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

              {(stage === 'SCAN_SHOW_STRIP' ||
                stage === 'SCAN_CONFIRM_PILL' ||
                stage === 'SCAN_NICKNAME' ||
                stage === 'SCAN_DURATION' ||
                stage === 'SCAN_ASK_TIME' ||
                stage === 'SCAN_ASK_MORE') && (
                <div className="flex-1 flex flex-col justify-between gap-2.5">
                  <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-amber-400/60 aspect-[16/10] shadow-xl">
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

                    <div
                      className={`absolute inset-3 border-2 border-dashed rounded-2xl pointer-events-none flex items-end justify-center pb-2 ${
                        focusReady ? 'border-emerald-400' : 'border-amber-400/70'
                      }`}
                    >
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                          isScanning
                            ? 'bg-amber-400 text-slate-950'
                            : focusReady && stage === 'SCAN_SHOW_STRIP'
                            ? 'bg-emerald-400 text-slate-950'
                            : 'bg-slate-950/85 text-amber-200'
                        }`}
                      >
                        {isScanning
                          ? 'Reading Tiny Foil Print…'
                          : stage === 'SCAN_SHOW_STRIP'
                          ? focusCoachText
                          : 'Strip Captured ✓'}
                      </span>
                    </div>

                    {stage === 'SCAN_SHOW_STRIP' && liveOcrPreview && (
                      <button
                        type="button"
                        onClick={() => void runCameraFirstEnrollScan('')}
                        className="absolute top-3 left-3 max-w-[68%] px-2.5 py-1 rounded-full bg-emerald-400 text-slate-950 font-black text-[10px] shadow-lg truncate"
                        title="Tap to confirm this detected medicine"
                      >
                        ✓ Camera Sees: {liveOcrPreview}
                      </button>
                    )}

                    {stage === 'SCAN_SHOW_STRIP' && !isScanning && (
                      <button
                        type="button"
                        onClick={() => void runCameraFirstEnrollScan('')}
                        className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1 shadow-lg"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        <span>Scan Now</span>
                      </button>
                    )}
                  </div>

                  {pendingMedDraft && (
                    <div className="bg-slate-950 border border-emerald-500/50 rounded-2xl p-3 space-y-2">
                      <div className="flex items-center gap-3">
                        {pendingMedDraft.visualSignature?.thumbnailDataUrl && (
                          <img
                            src={pendingMedDraft.visualSignature.thumbnailDataUrl}
                            alt={pendingMedDraft.name}
                            className="w-14 h-11 rounded-xl object-cover border border-emerald-400/40 shrink-0"
                          />
                        )}
                        <div className="text-xs min-w-0 flex-1">
                          <div className="font-black text-emerald-300 truncate">
                            {pendingMedDraft.name} {pendingMedDraft.dosage}
                          </div>
                          {pendingMedDraft.elderNickname && (
                            <div className="text-[11px] font-bold text-amber-300 truncate">
                              Hint: “{pendingMedDraft.elderNickname}”
                            </div>
                          )}
                          <div className="text-slate-300 text-[11px] line-clamp-1">
                            {pendingMedDraft.purpose}
                          </div>
                          {ocrEvidenceNote && (
                            <div className="text-[10px] text-slate-400 truncate">
                              {ocrEvidenceNote}
                            </div>
                          )}
                        </div>
                      </div>

                      {stage === 'SCAN_CONFIRM_PILL' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleConfirmPillMoveToNickname()}
                            className="flex-1 py-1.5 rounded-xl bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Yes, Correct</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRetryEnrollScan()}
                            className="flex-1 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-400/40 font-black text-xs flex items-center justify-center gap-1"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Retry Scan</span>
                          </button>
                        </div>
                      )}

                      {stage === 'SCAN_DURATION' && (
                        <div className="grid grid-cols-4 gap-1.5 pt-1">
                          {[
                            [3, '3 Days'],
                            [7, '1 Week'],
                            [10, '10 Days'],
                            [30, '1 Month'],
                          ].map(([days, label]) => (
                            <button
                              key={String(days)}
                              type="button"
                              onClick={() => void handleSetCourseDuration(Number(days))}
                              className="py-1.5 rounded-xl bg-slate-800 hover:bg-amber-400 hover:text-slate-950 text-amber-300 font-black text-[10px]"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-1">
                    <div className="text-[10px] font-black uppercase text-amber-400 flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5" /> DrishtiDawa Home Nurse
                    </div>
                    <p className="text-xs font-bold text-white leading-snug">{aiMessage}</p>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleOrbTap}
                        className={`p-3 rounded-full flex items-center justify-center ${
                          voiceState === 'LISTENING'
                            ? 'bg-emerald-500 text-slate-950 animate-pulse'
                            : 'bg-amber-400/20 text-amber-300'
                        }`}
                      >
                        <Mic className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTypeInput((p) => !p)}
                        className="p-2.5 rounded-full bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-700"
                      >
                        <Keyboard className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-[11px] text-emerald-300 font-semibold text-center min-h-[16px]">
                      {liveCaption ? `“${liveCaption}”` : 'Speak naturally or use quick buttons above…'}
                    </p>

                    {showTypeInput && (
                      <form onSubmit={handleTypedSubmit} className="w-full flex gap-2">
                        <input
                          type="text"
                          value={typedText}
                          onChange={(e) => setTypedText(e.target.value)}
                          placeholder="Type pill name, nickname, duration, or time…"
                          className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ---------- TAB 1: GRANDPA / GRANDMA LIVE COMPANION ---------- */}
          {stage !== 'WELCOME' && activeTab === 'COMPANION' && (
            <div className="flex-1 flex flex-col justify-between gap-2.5">
              <div
                className={`rounded-3xl p-3.5 border-2 transition-all ${
                  statusBannerTone === 'ALERT'
                    ? 'bg-red-600 text-white border-amber-300'
                    : statusBannerTone === 'SUCCESS'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                    : statusBannerTone === 'VERIFY'
                    ? 'bg-amber-400 text-slate-950 border-white'
                    : 'bg-slate-950 text-white border-amber-400/50'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-black uppercase opacity-85 mb-0.5">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />{' '}
                    {activeMed
                      ? `${activeMed.scheduledTime} • ${activeMed.courseDays || 7}d course`
                      : 'Ready to Scan'}
                  </span>
                  <span>{Math.round(lastConfidence * 100)}% Clarity</span>
                </div>
                <h2 className="text-lg font-black leading-tight">
                  {activeMed
                    ? activeMed.elderNickname
                      ? `“${activeMed.elderNickname}” (${activeMed.name})`
                      : `${activeMed.name} ${activeMed.dosage}`
                    : 'Show Any Medicine Strip'}
                </h2>
                <p className="text-xs font-bold mt-1 opacity-95 leading-snug">{aiMessage}</p>
              </div>

              <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-700 aspect-[16/10]">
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

                <div className="absolute bottom-2 inset-x-3 flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => void verifyMedicineInCamera(false)}
                    className="px-2.5 py-1 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
                    <span>{isScanning ? 'Reading…' : 'Verify / Retry'}</span>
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

              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black">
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
                  {simNoisy ? 'Noisy room: ON (52%)' : 'Noisy room: OFF'}
                </button>
              </div>

              {alerts.length > 0 && (
                <div
                  className={`rounded-2xl p-2.5 border text-xs space-y-1 ${
                    alerts[0].severity === 'EMERGENCY'
                      ? 'bg-red-950/90 border-red-500 text-red-100'
                      : 'bg-emerald-950/80 border-emerald-600/60 text-emerald-100'
                  }`}
                >
                  <div className="flex items-center justify-between font-black">
                    <span className="flex items-center gap-1 truncate">
                      {alerts[0].severity === 'EMERGENCY' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                      {alerts[0].title}
                    </span>
                    <span className="text-[10px] opacity-80 shrink-0">{alerts[0].timestamp}</span>
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    {alerts[0].whatsappDeepLink && (
                      <a
                        href={alerts[0].whatsappDeepLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-black text-[10px] flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> WhatsApp
                      </a>
                    )}
                    {alerts[0].emailFallbackLink && (
                      <a
                        href={alerts[0].emailFallbackLink}
                        className="px-2 py-0.5 rounded bg-slate-900 text-amber-300 border border-amber-400/40 font-bold text-[10px] flex items-center gap-1"
                      >
                        <Mail className="w-3 h-3" /> Email
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={handleOrbTap}
                      className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center ${
                        voiceState === 'LISTENING'
                          ? 'bg-emerald-500 text-slate-950 animate-pulse'
                          : 'bg-amber-400/20 text-amber-300'
                      }`}
                    >
                      <Mic className="w-4 h-4" />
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
                          : 'Say "Check", "Retry", "What is this?", or "I took it"'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTypeInput((p) => !p)}
                    className="p-2 rounded-xl bg-slate-900 text-slate-300 hover:text-amber-300 border border-slate-800 shrink-0"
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
                      placeholder='Type "Check", "Retry", or "Goli le liya"…'
                      className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </main>

        {/* ==================== CLEAN 3-TAB BOTTOM NAVIGATION ==================== */}
        {stage !== 'WELCOME' && (
          <nav
            aria-label="Primary 3-Tab Navigation"
            className="grid grid-cols-3 border-t border-slate-800 bg-slate-950/95 px-2 py-2"
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('COMPANION');
                setStage('PATIENT_HOME');
              }}
              className={`flex flex-col items-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${
                activeTab === 'COMPANION' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>Companion</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('SETUP');
                if (stage === 'PATIENT_HOME') {
                  setStage(profile.caregiverName ? 'SCAN_SHOW_STRIP' : 'SETUP_WHO');
                }
              }}
              className={`flex flex-col items-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${
                activeTab === 'SETUP' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Setup / Scan</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('CARE_PLAN')}
              className={`flex flex-col items-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${
                activeTab === 'CARE_PLAN' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Care Plan ({prescriptions.length})</span>
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
