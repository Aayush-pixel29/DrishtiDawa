import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Eye,
  Mic,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  Camera,
  MessageSquare,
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
  Sparkles,
  Copy,
  X,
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
  companionVocabulary,
} from './engines/medicalVocabulary';
import { bedsidePresence } from './engines/bedsidePresence';
import { verifyHeldStripAgainstTarget } from './engines/wrongPillVerifier';
import { renderSampleTabletopToCanvas } from './engines/visionScanner';
import {
  startMedicineScheduler,
  snoozeMedicineReminder,
  resetStaleDailyDoses,
  clearMedicineSnooze,
  localDayKey,
} from './engines/scheduler';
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
  decodeCarePlanShareHash,
} from './engines/careDatabase';

function parseTimeMinutes(timeStr: string): number {
  const m = String(timeStr || '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return 12 * 60;
  let hh = parseInt(m[1], 10);
  const mm = m[2] ? parseInt(m[2], 10) : 0;
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && hh < 12) hh += 12;
  if (ap === 'am' && hh === 12) hh = 0;
  return hh * 60 + mm;
}

function sortMedsByTime(meds: PrescriptionItem[]): PrescriptionItem[] {
  return [...meds].sort((a, b) => parseTimeMinutes(a.scheduledTime) - parseTimeMinutes(b.scheduledTime));
}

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
  const [voiceNote, setVoiceNote] = useState<string>('');
  const [liveCaption, setLiveCaption] = useState<string>('');
  const [isInAppWebView] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return /FBAN|FBAV|Instagram|LinkedInApp|WhatsApp|Twitter|Line|MicroMessenger|\bwv\b/i.test(
      navigator.userAgent
    );
  });
  const [showWebViewBanner, setShowWebViewBanner] = useState<boolean>(isInAppWebView);
  const [urlCopied, setUrlCopied] = useState<boolean>(false);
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
      if (saved) {
        const parsed = JSON.parse(saved) as PrescriptionItem[];
        return resetStaleDailyDoses(parsed).meds;
      }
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
  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('drishti_active_session_id');
      if (saved) return saved;
      const fresh = `sess-${Date.now()}`;
      localStorage.setItem('drishti_active_session_id', fresh);
      return fresh;
    } catch {
      return `sess-${Date.now()}`;
    }
  });
  const [focusCoachText, setFocusCoachText] = useState<string>('Hold printed side ~20 cm from camera');
  const [focusReady, setFocusReady] = useState<boolean>(false);
  const [activeMedId, setActiveMedId] = useState<string>(() => prescriptions[0]?.id || '');
  const [alerts, setAlerts] = useState<WhatsAppAlertMessage[]>([]);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [showJudgeTools, setShowJudgeTools] = useState<boolean>(false);
  const [annotatedPreview, setAnnotatedPreview] = useState<string>('');
  const [detectedOcrLines, setDetectedOcrLines] = useState<Array<{ text: string; confidence: number }>>([]);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [lastConfidence, setLastConfidence] = useState<number>(0.94);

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

  // Defer ~13MB ONNX warmup until user enters Setup/Companion (keeps initial landing fast for mobile visitors)
  useEffect(() => {
    if (stage !== 'WELCOME') {
      void warmUpOcr().catch(() => {});
    }
  }, [stage]);

  // Zero-Server Care-Plan Transfer Link (#import=...) — solves iOS Safari <-> Home Screen PWA isolation
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.hash.includes('import=')) return;
    const imported = decodeCarePlanShareHash(window.location.hash);
    if (!imported) return;
    const importedId = `sess-${Date.now()}`;
    try {
      localStorage.setItem('drishti_active_session_id', importedId);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore
    }
    const freshMeds = resetStaleDailyDoses(imported.prescriptions).meds;
    setSessionId(importedId);
    setProfile(imported.profile);
    setPrescriptions(freshMeds);
    setActiveMedId(freshMeds[0]?.id || '');
    setActiveTab(freshMeds.length > 0 ? 'COMPANION' : 'CARE_PLAN');
    setStage(freshMeds.length > 0 ? 'PATIENT_HOME' : 'SCAN_SHOW_STRIP');
    setAiMessage(
      `Imported ${imported.profile.patientRelation}'s care plan (${freshMeds.length} med${freshMeds.length === 1 ? '' : 's'}). Tap Check Strip or Mic to start.`
    );
  }, []);

  useEffect(() => {
    stageRef.current = stage;
    if (stage === 'SETUP_WHO') voiceEngine.setExpectedVocabulary(VOCAB_IDENTITY);
    else if (stage === 'SETUP_CONDITION') voiceEngine.setExpectedVocabulary(VOCAB_CONDITIONS);
    else if (stage === 'SETUP_CONTACT') voiceEngine.setExpectedVocabulary(VOCAB_CONTACT);
    else if (stage === 'PATIENT_HOME') {
      voiceEngine.setExpectedVocabulary(companionVocabulary(prescriptionsRef.current));
    } else voiceEngine.setExpectedVocabulary([]);

    // Whenever entering SCAN_SHOW_STRIP (including "Add Another" or "Scan New Pill"),
    // guarantee a 100% fresh live camera with zero leftover annotated image or stuck scan state!
    if (stage === 'SCAN_SHOW_STRIP') {
      setAnnotatedPreview('');
      setDetectedOcrLines([]);
      setLiveOcrPreview('');
      livePeekTextRef.current = '';
      isScanningRef.current = false;
      setIsScanning(false);
    }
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
      const liveTrack = streamRef.current.getVideoTracks()[0];
      if (liveTrack && liveTrack.readyState === 'live') {
        if (el.srcObject !== streamRef.current) {
          el.srcObject = streamRef.current;
        }
        el.play().catch(() => {});
        if (el.videoWidth > 0) setCameraReady(true);
      }
    }
  }, []);

  const cameraOpenPromiseRef = useRef<Promise<void> | null>(null);
  const cameraEpochRef = useRef<number>(0);

  const stopCameraTracks = useCallback(() => {
    cameraEpochRef.current++;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const ensureCameraOpen = useCallback(
    async (deviceIdOverride?: string) => {
      if (cameraOpenPromiseRef.current && !deviceIdOverride) {
        return cameraOpenPromiseRef.current;
      }
      const epoch = ++cameraEpochRef.current;
      const targetDeviceId = deviceIdOverride ?? selectedDeviceId;

      const run = (async () => {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          setCameraReady(false);
          setCameraError(
            isInAppWebView
              ? 'In-app browser blocked live camera — tap Open in Safari/Chrome, or use Upload / Sample Demo below'
              : 'Camera blocked here — open in Safari/Chrome over HTTPS, or use Upload Photo below'
          );
          return;
        }

        if (!deviceIdOverride && streamRef.current) {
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

        if (deviceIdOverride && streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          setCameraReady(false);
        }

        try {
          let stream: MediaStream;
          const primaryConstraints: MediaStreamConstraints = {
            video: targetDeviceId
              ? { deviceId: { exact: targetDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          };
          try {
            stream = await Promise.race([
              navigator.mediaDevices.getUserMedia(primaryConstraints),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(Object.assign(new Error('Camera timeout'), { name: 'TimeoutError' })), 5000)
              ),
            ]);
          } catch {
            stream = await Promise.race([
              navigator.mediaDevices.getUserMedia({ video: true, audio: false }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(Object.assign(new Error('Camera timeout'), { name: 'TimeoutError' })), 5000)
              ),
            ]);
          }

          if (epoch !== cameraEpochRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          const vTrack = stream.getVideoTracks()[0];
          if (vTrack) {
            vTrack.onended = () => {
              if (streamRef.current === stream) {
                streamRef.current = null;
                setCameraReady(false);
              }
            };
            const caps = typeof vTrack.getCapabilities === 'function' ? (vTrack.getCapabilities() as any) : null;
            if (caps?.focusMode?.includes?.('continuous') && typeof vTrack.applyConstraints === 'function') {
              vTrack
                .applyConstraints({
                  advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
                })
                .catch(() => {});
            }
          }

          streamRef.current = stream;
          setCameraError('');
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play().catch(() => {});
          }
          setCameraReady(true);

          const allDevs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = allDevs.filter((d) => d.kind === 'videoinput');
          setVideoDevices(cams);
          const activeId = vTrack?.getSettings?.().deviceId || '';
          if (activeId) setSelectedDeviceId(activeId);
        } catch (err: unknown) {
          if (epoch !== cameraEpochRef.current) return;
          const errName = err instanceof Error ? err.name : '';
          setCameraReady(false);
          setCameraError(
            errName === 'NotReadableError' || errName === 'TrackStartError'
              ? 'Camera is held by another tab/app — close it & click Retry, or Upload Photo'
              : errName === 'NotAllowedError'
              ? 'Camera permission blocked — allow camera in browser bar & click Retry'
              : errName === 'NotFoundError'
              ? 'No active camera found — check Chrome camera selector or use Upload Strip Photo'
              : `Camera unavailable (${errName || 'check permission'}) — click Retry or Upload Photo`
          );
        }
      })();

      cameraOpenPromiseRef.current = run;
      try {
        await run;
      } finally {
        if (cameraOpenPromiseRef.current === run) {
          cameraOpenPromiseRef.current = null;
        }
      }
    },
    [selectedDeviceId, facingMode]
  );

  // Camera only needs to stay open when actually showing a strip (never during pure talking steps!)
  const needsCamera =
    stage !== 'WELCOME' &&
    ((activeTab === 'COMPANION' && stage === 'PATIENT_HOME') ||
      (activeTab === 'SETUP' && stage === 'SCAN_SHOW_STRIP'));

  useEffect(() => {
    if (needsCamera) {
      void ensureCameraOpen();
    } else {
      stopCameraTracks();
    }
  }, [needsCamera, ensureCameraOpen, stopCameraTracks]);

  useEffect(() => {
    return () => {
      const activeStream = streamRef.current;
      const snapEpoch = cameraEpochRef.current;
      setTimeout(() => {
        if (activeStream && cameraEpochRef.current === snapEpoch && !videoRef.current) {
          activeStream.getTracks().forEach((t) => t.stop());
          if (streamRef.current === activeStream) streamRef.current = null;
        }
      }, 250);
    };
  }, []);

  const grabBestFrame = useCallback(async (allowSampleFallback = true): Promise<{
    canvas: HTMLCanvasElement;
    brightness: number;
  } | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
      const { brightness } = await captureSharpestFrame(videoRef.current, canvas, 3, 55);
      return { canvas, brightness };
    }

    if (!allowSampleFallback) return null;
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
        isoTimestamp: new Date().toISOString(),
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

  // Camera + Voice Simultaneous Enrollment: uses fresh PP-OCRv4 full-res read + annotated bounding boxes!
  const runCameraFirstEnrollScan = useCallback(
    async (spokenHint = '', canvasOverride?: HTMLCanvasElement, isHd = false) => {
      if (isScanningRef.current) return;
      isScanningRef.current = true;
      setIsScanning(true);
      setAnnotatedPreview('');
      setDetectedOcrLines([]);
      voiceEngine.resetBuffers();

      let confirmSpeechText = '';
      const lang = langRef.current;

      try {
        const frame = canvasOverride
          ? {
              canvas: canvasOverride,
              brightness: brightnessScore(canvasOverride, canvasOverride.width, canvasOverride.height),
            }
          : await grabBestFrame(false);
        if (!frame) {
          const msg =
            lang === 'hi-IN'
              ? 'कैमरा चालू नहीं है। कृपया Retry Camera, HD Photo या Upload दबाएं।'
              : 'Camera is not active. Tap Retry Camera, HD Photo, or Upload Photo.';
          setOcrEvidenceNote(msg);
          confirmSpeechText = msg;
          return;
        }
        setOcrEvidenceNote('PP-OCRv4 reading tiny print...');

        const [ocrRes, visual] = await Promise.all([
          readLabel(frame.canvas, frame.brightness, isHd),
          Promise.resolve(extractVisualSignatureFromCanvas(frame.canvas)),
        ]);

        if (ocrRes.annotatedImage) setAnnotatedPreview(ocrRes.annotatedImage);
        setDetectedOcrLines(ocrRes.detectedLines || []);

        const primaryOcrText = ocrRes.text.trim() || livePeekTextRef.current.trim();
        let id = identifyFromLabel(primaryOcrText, spokenHint, ocrRes.trustedWords);
        id = await refineUnknownSaltsOnline(id);

        const hasReadableId = Boolean(id.brandName || id.salts.length > 0);
        const fallbackParsed = spokenHint ? parseCaregiverTeachSpeech(spokenHint) : null;
        const resolvedName =
          id.brandName ||
          id.salts[0]?.name ||
          (spokenHint ? fallbackParsed?.name : '') ||
          'Medicine name not visible';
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
          `${primaryOcrText} ${id.salts.map((s) => s.name).join(' ')}`
        );

        setPendingMedDraft({ ...draft, courseDays: 7, daysCompleted: 0, pillsRemaining: 7 });
        setOcrEvidenceNote(
          id.evidence[0] ||
            (ocrRes.detectedLines?.length
              ? `PP-OCRv4 read ${ocrRes.detectedLines.length} lines (${ocrRes.elapsedMs || 0}ms)`
              : `Captured ${visual.visualSignature.dominantColorLabel}`)
        );
        livePeekTextRef.current = '';
        setLiveOcrPreview('');
        setStage('SCAN_CONFIRM_PILL');
        setLiveCaption('');

        confirmSpeechText = nurseSay(lang, 'CONFIRM_PILL', {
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
        });
      } finally {
        // Release scanning lock BEFORE awaiting TTS so the UI & Upload Photo NEVER stay stuck!
        isScanningRef.current = false;
        setIsScanning(false);
      }

      if (confirmSpeechText) {
        await say(confirmSpeechText, lang);
      }
    },
    [grabBestFrame, say]
  );

  // Live 2ms Camera Focus & Glare Coach (runs purely in-browser so background HTTP requests NEVER lock PP-OCRv4!)
  useEffect(() => {
    if (stage !== 'SCAN_SHOW_STRIP' || activeTab !== 'SETUP' || !cameraReady) return;
    const timer = setInterval(() => {
      if (isScanningRef.current || !videoRef.current) return;
      const q = inspectLiveFrameQuality(videoRef.current);
      setFocusReady(q.ready);
      setFocusCoachText(langRef.current === 'hi-IN' ? q.hintHi : q.hintEn);
    }, 900);
    return () => {
      clearInterval(timer);
    };
  }, [stage, activeTab, cameraReady]);

  const handleRetryEnrollScan = useCallback(async () => {
    voiceEngine.resetBuffers();
    livePeekTextRef.current = '';
    setLiveOcrPreview('');
    setAnnotatedPreview('');
    setDetectedOcrLines([]);
    setPendingMedDraft(null);
    setOcrEvidenceNote('');
    setLiveCaption('');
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
    const lang = langRef.current;
    if (!draft) {
      setStage('SCAN_SHOW_STRIP');
      await say(
        nurseSay(lang, 'ASK_SCAN_STRIP', {
          caregiverName: profileRef.current.caregiverName,
          patientRelation: profileRef.current.patientRelation,
        }),
        lang
      );
      return;
    }
    setStage('SCAN_NICKNAME');
    setLiveCaption('');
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
      const lang = langRef.current;
      if (!draft) {
        setStage('SCAN_SHOW_STRIP');
        await say(
          nurseSay(lang, 'ASK_SCAN_STRIP', {
            caregiverName: profileRef.current.caregiverName,
            patientRelation: profileRef.current.patientRelation,
          }),
          lang
        );
        return;
      }
      const updated: PrescriptionItem = {
        ...draft,
        courseDays: days,
        daysCompleted: 0,
        pillsRemaining: days,
      };
      setPendingMedDraft(updated);
      setStage('SCAN_ASK_TIME');
      setLiveCaption('');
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
    async (explainAnyUnknown = false, canvasOverride?: HTMLCanvasElement, isHd = false) => {
      if (isScanningRef.current) return;
      isScanningRef.current = true;
      setIsScanning(true);
      setAnnotatedPreview('');
      setDetectedOcrLines([]);
      voiceEngine.resetBuffers();
      pendingConfirmRef.current = null;
      try {
        const meds = prescriptionsRef.current;
        const target = meds.find((m) => m.id === activeMedIdRef.current) || meds[0] || null;
        const frame = canvasOverride
          ? {
              canvas: canvasOverride,
              brightness: brightnessScore(canvasOverride, canvasOverride.width, canvasOverride.height),
            }
          : await grabBestFrame(false);
        if (!frame) {
          const msg =
            langRef.current === 'hi-IN'
              ? 'कैमरा चालू नहीं है। कृपया Retry Camera, HD Photo या Upload दबाएं।'
              : langRef.current === 'mr-IN'
              ? 'कॅमेरा चालू नाही. कृपया Retry Camera, HD Photo किंवा Upload दाबा.'
              : 'Camera is not active. Tap Retry Camera, HD Photo, or Upload Photo.';
          setStatusBannerTone('ALERT');
          await say(msg, langRef.current);
          return;
        }

        setStatusBannerTone('VERIFY');
        const lang = langRef.current;

        if (explainAnyUnknown || !target) {
          const ocrRes = await readLabel(frame.canvas, frame.brightness, isHd);
          if (ocrRes.annotatedImage) setAnnotatedPreview(ocrRes.annotatedImage);
          setDetectedOcrLines(ocrRes.detectedLines || []);
          let id = identifyFromLabel(ocrRes.text, '', ocrRes.trustedWords);
          id = await refineUnknownSaltsOnline(id);
          setLastConfidence(id.confidence);

          const desc = describeIdentification(id, lang);
          if (!desc) {
            setStatusBannerTone('ALERT');
            await say(
              lang === 'hi-IN'
                ? 'पत्ते पर दवा या कंपनी का नाम साफ़ नहीं दिखा। कृपया पूरे पत्ते का साफ़ व्यू दिखाएं या HD Photo अपलोड करके दोबारा "चेक" बोलें।'
                : lang === 'mr-IN'
                ? 'पाकिटावर औषधाचे किंवा कंपनीचे नाव स्पष्ट दिसले नाही. कृपया पूर्ण पाकीट दाखवा किंवा HD Photo अपलोड करा.'
                : 'I could not see the medicine or company name clearly on this strip. Please show the full package view or upload an HD photo, then say Retry.',
              lang
            );
            return;
          }
          setStatusBannerTone('SUCCESS');
          await say(desc, lang);
          return;
        }

        const verdict = await verifyHeldStripAgainstTarget(frame.canvas, target, meds, lang, isHd);
        if (verdict.annotatedImage) setAnnotatedPreview(verdict.annotatedImage);
        if (verdict.detectedLines) setDetectedOcrLines(verdict.detectedLines);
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
            `${profileRef.current.patientRelation} held up ${verdict.identification?.brandName || verdict.detectedColorLabel} instead of scheduled ${target.name} ${target.dosage} (${target.stripLabel}).`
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
      } finally {
        isScanningRef.current = false;
        setIsScanning(false);
      }
    },
    [dispatchCaregiverAlert, grabBestFrame, say]
  );

  // Instant Upload Strip Photo backup (downscales 12MP iPhone/Android photos to 1280px max so iOS Safari never crashes or times out!)
  const handleUploadStripPhoto = useCallback(
    (file: File | null, mode: 'ENROLL' | 'VERIFY') => {
      if (!file) return;
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const natW = img.naturalWidth || 1280;
        const natH = img.naturalHeight || 720;
        const maxSide = 1280;
        const scale = Math.max(natW, natH) > maxSide ? maxSide / Math.max(natW, natH) : 1;
        const canvas = canvasRef.current || document.createElement('canvas');
        canvas.width = Math.round(natW * scale);
        canvas.height = Math.round(natH * scale);
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        if (mode === 'ENROLL') {
          void runCameraFirstEnrollScan('', canvas, true);
        } else {
          void verifyMedicineInCamera(false, canvas, true);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setCameraError('Could not open that photo format — please choose a JPEG/PNG image or retake.');
      };
      img.src = url;
    },
    [runCameraFirstEnrollScan, verifyMedicineInCamera]
  );

  // Instant 1-tap Sample Strip Demo (lets visitors without a pill strip test the real OCR + safety pipeline)
  const handleTrySampleStripDemo = useCallback(
    async (mode: 'ENROLL' | 'VERIFY') => {
      voiceEngine.unlockAudio();
      void bedsidePresence.requestMotionPermission();
      const canvas = canvasRef.current || document.createElement('canvas');
      renderSampleTabletopToCanvas(canvas, false, 'BLUE_LEFT_2PM');
      if (mode === 'ENROLL') {
        setActiveTab('SETUP');
        setStage('SCAN_SHOW_STRIP');
        await runCameraFirstEnrollScan('', canvas, false);
      } else {
        setActiveTab('COMPANION');
        setStage('PATIENT_HOME');
        await verifyMedicineInCamera(false, canvas, false);
      }
    },
    [runCameraFirstEnrollScan, verifyMedicineInCamera]
  );

  const triggerScheduledReminder = useCallback(
    async (medId?: string) => {
      const p = profileRef.current;
      const meds = sortMedsByTime(prescriptionsRef.current);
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
      voiceEngine.unlockAudio();
      voiceEngine.playAttentionChime(3);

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
        const invalidName =
          !parsed.caregiverName ||
          parsed.caregiverName === 'Caregiver' ||
          /^(hello|hi|hey|ok|okay|wait|yes|no|namaste|haan|nahi|um|uh|testing|test)$/i.test(
            parsed.caregiverName.trim()
          );
        if (invalidName) {
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? 'माफ़ कीजिए, नाम साफ़ सुनाई नहीं दिया। कृपया अपना नाम और किसके लिए सेटअप कर रहे हैं बताएं — जैसे "मैं आयुष हूँ, दादाजी के लिए"।'
              : detectedLang === 'mr-IN'
              ? 'माफ करा, नाव नीट ऐकू आले नाही. कृपया तुमचे नाव आणि कोणासाठी सेटअप करत आहात ते सांगा — जसे "मी आयुष, आजोबांसाठी".'
              : 'I did not catch your name clearly. Please say your name and who this is for — like "I am Aayush, for my Grandfather".',
            detectedLang
          );
          return;
        }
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
        voiceEngine.setPatienceMs(1350);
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
        const lowerCond = text.toLowerCase().trim();
        if (/^(hello|hi|hey|ok|okay|wait|um|uh|hmm|ek minute|ruko)$/i.test(lowerCond)) {
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? 'कृपया उनकी स्वास्थ्य स्थिति बताएं — जैसे बीपी, शुगर, लकवा, या "कोई खास बीमारी नहीं"।'
              : detectedLang === 'mr-IN'
              ? 'कृपया त्यांची तब्येत सांगा — जसे बीपी, शुगर, लकवा, किंवा "काही नाही".'
              : 'Please tell me their health conditions — like high BP, diabetes, stroke, or say "none".',
            detectedLang
          );
          return;
        }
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
        voiceEngine.setPatienceMs(2000);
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
        const lowerSkip = text.toLowerCase().trim();
        if (/^(skip|demo|later|no|none|skip it|rehne do)$/i.test(lowerSkip)) {
          voiceEngine.setPatienceMs(1150);
          setLiveCaption('');
          if (singleEditRef.current) {
            setSingleSectionEdit(false);
            setActiveTab('CARE_PLAN');
            setStage('PATIENT_HOME');
            await say('Skipped contact update.', detectedLang, false);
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

        const contact = parseContactSpeech(text, p.caregiverName);
        const validNewPhone = contact.phone && contact.phone.replace(/\D/g, '').length >= 10
          ? contact.formattedPhone || contact.phone
          : '';

        if (!validNewPhone && !contact.email) {
          setLiveCaption('');
          await say(
            detectedLang === 'hi-IN'
              ? '10 अंकों का व्हाट्सएप मोबाइल नंबर साफ़ सुनाई नहीं दिया। कृपया 10 अंक बोलें — या कीबोर्ड आइकन पर टाइप करें।'
              : detectedLang === 'mr-IN'
              ? '१० अंकी व्हॉट्सॲप नंबर नीट ऐकू आला नाही. कृपया १० अंक बोला — किंवा कीबोर्डवर टाइप करा.'
              : 'I did not catch your 10-digit WhatsApp mobile number clearly. Please say the 10 digits or tap the keyboard icon.',
            detectedLang
          );
          return;
        }

        voiceEngine.setPatienceMs(1150);
        setProfile((prev) => ({
          ...prev,
          caregiverPhone: validNewPhone || prev.caregiverPhone,
          caregiverEmail: contact.email || prev.caregiverEmail,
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
        const lowerScan = text.toLowerCase().trim();
        // Ignore filler pauses like "wait" / "hold on" / "ek minute" so we don't scan an empty frame
        if (/^(wait|hold on|one second|ek minute|ruko|hmm|um|uh|hello|hi)$/i.test(lowerScan)) {
          return;
        }
        // If user says "scan now" / "scan" / "scan karo" / "dekho" / "check" (or ASR hears "can now"), pass empty spokenHint so OCR brand wins!
        const wordCount = lowerScan.split(/\s+/).filter(Boolean).length;
        const isPureScanCommand =
          wordCount <= 4 &&
          (/\b(scan|skan|check|capture|ready|dekho|can now|karo|bagha)\b/i.test(lowerScan) ||
            /(स्कैन|देखो|चेक|बघा)/.test(text));
        await runCameraFirstEnrollScan(isPureScanCommand ? '' : text);
        return;
      }

      if (currentStage === 'SCAN_CONFIRM_PILL') {
        const lower = text.toLowerCase();
        setLiveCaption('');

        if (
          (/\b(retry|again|rescan|re-scan|dobara|phir se|galat|wrong|nahi|no|nako)\b/i.test(lower) ||
            /(नहीं|नही|नको|गलत|फिर से|दोबारा)/.test(text)) &&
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
          } else {
            setStage('SCAN_SHOW_STRIP');
            await say(
              nurseSay(detectedLang, 'ASK_SCAN_STRIP', {
                caregiverName: p.caregiverName,
                patientRelation: p.patientRelation,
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
        } else {
          setStage('SCAN_SHOW_STRIP');
          await say(nurseSay(detectedLang, 'ASK_SCAN_STRIP', { patientRelation: p.patientRelation }), detectedLang);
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
        } else {
          setStage('SCAN_SHOW_STRIP');
          await say(nurseSay(detectedLang, 'ASK_SCAN_STRIP', { patientRelation: p.patientRelation }), detectedLang);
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
        } else if (
          /\b(no|nope|done|finish|finished|start|ready|complete|nahi|nahin|nako|bas|shuru)\b/i.test(lower) ||
          /(नहीं|नको|बस|शुरू)/.test(text)
        ) {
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
        } else {
          await say(
            detectedLang === 'hi-IN'
              ? 'एक और दवा जोड़ने के लिए "हाँ" बोलिए, या बुजुर्ग स्क्रीन पर जाने के लिए "शुरू करो" बोलिए।'
              : 'Say "Add another" for another pill, or say "Start" / "Done" to open the elder companion screen.',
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

        if (parsed.intent === 'REPEAT_LOUDER') {
          voiceEngine.repeatLastSpoken();
          return;
        }

        if (parsed.intent === 'SNOOZE' && currentTarget) {
          snoozeMedicineReminder(currentTarget.id, 10);
          await say(
            detectedLang === 'hi-IN'
              ? `ठीक है, ${currentTarget.elderNickname || currentTarget.name} के लिए 10 मिनट बाद फिर याद दिलाऊँगी।`
              : detectedLang === 'mr-IN'
              ? `ठीक आहे, ${currentTarget.elderNickname || currentTarget.name} साठी १० मिनिटांनी पुन्हा आठवण देईन.`
              : `Okay, I will remind you about ${currentTarget.elderNickname || currentTarget.name} in 10 minutes.`,
            detectedLang
          );
          return;
        }

        if (parsed.intent === 'WHICH_PILL') {
          const med = parsed.matchedPrescription || currentTarget;
          if (!med) {
            await say(
              detectedLang === 'hi-IN'
                ? 'अभी कोई दवा सेट नहीं है। परिवार से सेटअप करवाइए।'
                : 'No medicine is set up yet. Ask your family to add a strip first.',
              detectedLang
            );
            return;
          }
          setActiveMedId(med.id);
          setStatusBannerTone('VERIFY');
          await say(
            nurseSay(detectedLang, 'WHICH_PILL', {
              patientRelation: p.patientRelation,
              medName: `${med.name} ${med.dosage}`.trim(),
              medColor: med.stripLabel,
              medTime: med.scheduledTime,
              nickname: med.elderNickname,
              medWarning: med.doseInstruction,
            }),
            detectedLang
          );
          return;
        }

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
          const todayDay = localDayKey(new Date());
          if (marked) {
            clearMedicineSnooze(med.id);
            setPrescriptions((prev) =>
              prev.map((m) =>
                m.id === med.id
                  ? {
                    ...m,
                    status: 'TAKEN',
                    lastTakenDayKey: todayDay,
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
              ? `अलर्ट! अलर्ट! ${marked ? `मैंने ${med.name} दर्ज कर ली है, लेकिन` : 'मैंने दवा दर्ज नहीं की है और'} मैंने तुरंत ${cg} को व्हाट्सएप अलर्ट भेज दिया है कि आपको ${parsed.matchedSymptom || 'तकलीफ़'} हो रही है। कृपया बैठकर आराम कीजिए।`
              : `Alert! Alert! ${marked ? `I have logged ${med.name}, and I` : 'I'} am sending an urgent alert to ${cg} right now because you feel ${parsed.matchedSymptom || 'discomfort'}. Please sit down and rest.`,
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
              ? `अलर्ट! अलर्ट! कृपया आराम से बैठ जाइए। मैं अभी ${cg} को व्हाट्सएप अलर्ट भेज रही हूँ।`
              : `Alert! Alert! Please sit down and rest. I am sending an urgent alert to ${cg} right now about your ${parsed.matchedSymptom || 'discomfort'}.`,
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
          if (!passesZeroGuessSafety(confidence)) {
            setStatusBannerTone('ALERT');
            await say(
              detectedLang === 'hi-IN'
                ? 'कमरे में थोड़ा शोर है। मैं अंदाज़ा नहीं लगाऊँगी—कृपया साफ़ बोलिए "गोली ले ली" या "चेक करो"।'
                : 'There is background noise. I will not log your dose by guessing. Please say clearly: "I took it" or "Check".',
              detectedLang
            );
            return;
          }
          pendingConfirmRef.current = null;
          const med = parsed.matchedPrescription || currentTarget;
          const todayDay = localDayKey(new Date());
          clearMedicineSnooze(med.id);
          const updatedMeds = prescriptionsRef.current.map((m) =>
            m.id === med.id
              ? {
                  ...m,
                  status: 'TAKEN' as const,
                  lastTakenDayKey: todayDay,
                  daysCompleted: Math.min(m.courseDays || 7, (m.daysCompleted || 0) + 1),
                }
              : m
          );
          setPrescriptions(updatedMeds);
          const nextDue = sortMedsByTime(updatedMeds).find((m) => m.status === 'PENDING');
          if (nextDue) setActiveMedId(nextDue.id);
          setStatusBannerTone('SUCCESS');
          const cg = p.caregiverName || 'your family';
          await say(
            detectedLang === 'hi-IN'
              ? `बहुत बढ़िया! ${med.name} (${med.scheduledTime}) दर्ज हो गई है और ${cg} को सूचना भेज दी गई है।${nextDue ? ` अगली दवा ${nextDue.scheduledTime} पर ${nextDue.name} है।` : ''}`
              : `Great! I have marked ${med.name} (${med.scheduledTime}) as taken and alerted ${cg}.${nextDue ? ` Your next dose is ${nextDue.name} at ${nextDue.scheduledTime}.` : ''}`,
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
        void processUserUtterance(p.transcript, p.confidence);
      }
    });
    voiceEngine.onStatusChange((st, note) => {
      setVoiceState(st);
      if (note) {
        setVoiceNote(note);
        if (/unavailable|blocked|unreachable|no microphone/i.test(note)) {
          setShowTypeInput(true);
        }
      }
    });
    if (!voiceEngine.isWebSpeechSupported()) {
      setVoiceNote('Voice mic unavailable in this browser — type below or open in Chrome/Safari');
      setShowTypeInput(true);
    }
  }, [processUserUtterance]);

  useEffect(() => {
    if (prescriptions.length === 0) return;
    const stop = startMedicineScheduler({
      getMeds: () => prescriptionsRef.current,
      escalationMinutes: 30,
      onDue: (med) => {
        setActiveTab('COMPANION');
        setStage('PATIENT_HOME');
        setActiveMedId(med.id);
        void triggerScheduledReminder(med.id);
      },
      onMissedEscalation: (med) => {
        voiceEngine.playChime(true);
        dispatchCaregiverAlert(
          'WARNING',
          `⏰ Missed Dose (30m+): ${med.name}`,
          `${profileRef.current.patientRelation || 'Elder'} has not taken ${med.name} ${med.dosage} scheduled for ${med.scheduledTime}. Please call and check on them.`
        );
      },
    });
    return () => {
      stop();
    };
  }, [prescriptions.length, stage, triggerScheduledReminder, dispatchCaregiverAlert]);

  useEffect(() => {
    if (stage !== 'PATIENT_HOME' || activeTab !== 'COMPANION') {
      bedsidePresence.disable();
      return;
    }
    bedsidePresence.setCallback((reason) => {
      if (voiceStateRef.current === 'SPEAKING') return;
      voiceEngine.startListening();
      if (reason === 'pickup' && voiceStateRef.current === 'IDLE') {
        voiceEngine.playChime(false);
      }
    });
    void bedsidePresence.enable();
    if (voiceStateRef.current !== 'SPEAKING') {
      voiceEngine.startListening();
    }
    return () => {
      bedsidePresence.disable();
    };
  }, [stage, activeTab]);

  // Start Fresh Setup (creates a new database session ID and clears current form cleanly!)
  const handleStartFreshSetup = async () => {
    voiceEngine.unlockAudio();
    void bedsidePresence.requestMotionPermission();
    voiceEngine.setPatienceMs(1350);
    voiceEngine.stopListening();
    window.speechSynthesis?.cancel();
    localStorage.removeItem(STORAGE_PROFILE);
    localStorage.removeItem(STORAGE_MEDS);
    const freshId = `sess-${Date.now()}`;
    try {
      localStorage.setItem('drishti_active_session_id', freshId);
    } catch {
      // ignore
    }
    setSessionId(freshId);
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
    voiceEngine.unlockAudio();
    void bedsidePresence.requestMotionPermission();
    try {
      localStorage.setItem('drishti_active_session_id', sess.id);
    } catch {
      // ignore
    }
    const freshMeds = resetStaleDailyDoses(sess.prescriptions).meds;
    setSessionId(sess.id);
    setProfile(sess.profile);
    setPrescriptions(freshMeds);
    setAlerts(sess.alerts || []);
    setActiveMedId(freshMeds[0]?.id || '');
    setActiveTab('COMPANION');
    setStage('PATIENT_HOME');
    await say(
      nurseSay(langRef.current, 'LISTENING_READY', {
        patientRelation: sess.profile.patientRelation,
      }),
      langRef.current
    );
  };

  const handleDeleteSavedSession = async (id: string) => {
    const rem = await deleteCareSessionFromDb(id);
    setSavedSessions(rem);
  };

  const handleOpenExistingCompanion = async () => {
    voiceEngine.unlockAudio();
    void bedsidePresence.requestMotionPermission();
    setActiveTab('COMPANION');
    setStage('PATIENT_HOME');
    await triggerScheduledReminder();
  };

  // Individual Section Edit/Retry from Care Plan Tab
  const handleEditSectionFromCarePlan = async (section: 'WHO' | 'CONDITION' | 'CONTACT' | 'ADD_MED') => {
    voiceEngine.unlockAudio();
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
    voiceEngine.unlockAudio();
    void bedsidePresence.requestMotionPermission();
    if (voiceState === 'SPEAKING') {
      voiceEngine.interruptAndListen();
    } else if (!voiceEngine.flushNow()) {
      voiceEngine.startListening();
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    voiceEngine.unlockAudio();
    if (!typedText.trim()) return;
    const msg = typedText.trim();
    setTypedText('');
    setShowTypeInput(false);
    void processUserUtterance(msg, 0.98);
  };

  const hasSavedProfile = Boolean(profile.caregiverName);

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-white flex items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-[420px] h-[100dvh] sm:h-auto sm:min-h-[820px] sm:max-h-[880px] bg-slate-900 sm:rounded-[40px] sm:border-[6px] sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden relative">
        {showWebViewBanner && (
          <div className="bg-amber-400 text-slate-950 px-3 py-2 text-[11px] font-bold flex items-center justify-between gap-2 shrink-0">
            <span className="leading-tight">
              In-app browser detected — tap <strong>⋯ → Open in Safari/Chrome</strong> for live Camera &amp; Mic.
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href).catch(() => {});
                  setUrlCopied(true);
                  setTimeout(() => setUrlCopied(false), 2000);
                }}
                className="px-2 py-1 rounded bg-slate-950 text-amber-300 text-[10px] font-black flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                <span>{urlCopied ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowWebViewBanner(false)}
                className="p-1 rounded hover:bg-amber-500"
                aria-label="Dismiss browser notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {/* Top Header */}
        <header className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between border-b border-slate-800/80 bg-slate-900/95 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shadow shrink-0">
              <Eye className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-black tracking-tight leading-none">
                Drishti<span className="text-amber-400">Dawa</span>
              </h1>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5 truncate">
                {stage === 'WELCOME'
                  ? 'Personal Voice & Vision Nurse'
                  : activeTab === 'COMPANION'
                    ? `${profile.patientRelation || 'Elder'} Companion`
                    : activeTab === 'CARE_PLAN'
                      ? 'Care Plan & Alarms'
                      : 'Voice & Vision Setup'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Visible EN | हिं | म Language Switcher */}
            <div className="flex items-center rounded-full bg-slate-950 border border-slate-700 p-0.5 text-[9px] font-black">
              {([
                ['en-IN', 'EN'],
                ['hi-IN', 'हिं'],
                ['mr-IN', 'म'],
              ] as Array<[SupportedLanguage, string]>).map(([code, lbl]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    voiceEngine.unlockAudio();
                    langRef.current = code;
                    setNurseLang(code);
                    voiceEngine.setLanguage(code);
                  }}
                  className={`px-1.5 py-0.5 rounded-full transition ${
                    nurseLang === code ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <span
              className={`px-2 py-1 rounded-full text-[9px] font-black flex items-center gap-1 ${voiceState === 'LISTENING'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : voiceState === 'SPEAKING'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                  : 'bg-slate-800 text-slate-400'
                }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${voiceState === 'LISTENING'
                  ? 'bg-emerald-400 animate-ping'
                  : voiceState === 'SPEAKING'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-500'
                  }`}
              />
              {voiceState === 'LISTENING'
                ? 'Live'
                : voiceState === 'SPEAKING'
                  ? 'Talk'
                  : stage === 'PATIENT_HOME'
                    ? 'Bedside'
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
        <main className="flex-1 flex flex-col justify-between p-4 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-y-auto gap-3">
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
                voiceEngine.unlockAudio();
                void bedsidePresence.requestMotionPermission();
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
              onTrySampleDemo={() => void handleTrySampleStripDemo('ENROLL')}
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
                        className={`px-2.5 py-1 rounded-full ${stage === st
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
                      <span className="font-bold text-white text-right max-w-[190px] truncate">
                        {profile.caregiverName
                          ? `${profile.caregiverName} → ${profile.patientRelation}`
                          : voiceNote || 'Listening…'}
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
                        className={`w-14 h-14 p-4 rounded-full flex items-center justify-center transition-all ${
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
                      {liveCaption
                        ? `“${liveCaption}”`
                        : voiceNote || 'Speak in Hindi, English, or Marathi…'}
                    </p>

                    {stage === 'SETUP_CONTACT' && (
                      <button
                        type="button"
                        onClick={() => void processUserUtterance('skip', 0.99)}
                        className="px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-[11px]"
                      >
                        Skip Contact for Quick Demo →
                      </button>
                    )}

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
                          className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-2 text-base text-white focus:outline-none"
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
                    {/* Show live camera ONLY during SCAN_SHOW_STRIP, or captured annotated snapshot during SCAN_CONFIRM_PILL.
                        Hide camera completely during pure talking steps (Nickname, Duration, Time, Add More)! */}
                    {(stage === 'SCAN_SHOW_STRIP' || (stage === 'SCAN_CONFIRM_PILL' && annotatedPreview)) && (
                      <div className="relative shrink-0 rounded-3xl overflow-hidden bg-slate-950 border-2 border-amber-400/60 aspect-[16/10] shadow-xl">
                        {stage === 'SCAN_SHOW_STRIP' && (
                          <video
                            ref={bindVideoElement}
                            autoPlay
                            muted
                            playsInline
                            onLoadedMetadata={(e) => {
                              e.currentTarget.play().catch(() => {});
                              if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                            }}
                            onPlaying={(e) => {
                              if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                            }}
                            className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
                          />
                        )}
                        {stage === 'SCAN_CONFIRM_PILL' && annotatedPreview && (
                          <img
                            src={annotatedPreview}
                            alt="PP-OCRv4 detected text boxes"
                            className="absolute inset-0 w-full h-full object-contain bg-slate-950"
                          />
                        )}
                        {stage === 'SCAN_SHOW_STRIP' && !cameraReady && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs p-4 text-center gap-2 bg-slate-950/90">
                            <Camera className="w-8 h-8 text-amber-400" />
                            <span>{cameraError || 'Opening camera…'}</span>
                            <div className="flex flex-wrap items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void ensureCameraOpen()}
                                className="px-2.5 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs"
                              >
                                Retry Cam
                              </button>
                              <label className="px-2.5 py-1.5 rounded-full bg-sky-400 text-slate-950 font-black text-xs cursor-pointer">
                                📸 HD Photo
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  className="hidden"
                                  onChange={(e) => {
                                    handleUploadStripPhoto(e.target.files?.[0] || null, 'ENROLL');
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <label className="px-2.5 py-1.5 rounded-full bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer">
                                Upload
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    handleUploadStripPhoto(e.target.files?.[0] || null, 'ENROLL');
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => void handleTrySampleStripDemo('ENROLL')}
                                className="px-2.5 py-1.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/40 font-black text-xs flex items-center gap-1"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Sample Strip</span>
                              </button>
                            </div>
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
                              ? 'Reading Strip Text…'
                              : stage === 'SCAN_SHOW_STRIP'
                              ? focusCoachText
                              : 'Strip Text Captured ✓'}
                          </span>
                        </div>

                        {stage === 'SCAN_SHOW_STRIP' && (
                          <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1.5 pointer-events-none">
                            <div className="flex items-center gap-1 min-w-0 flex-1 pointer-events-auto">
                              <label
                                className="shrink-0 px-2 py-1 rounded-full bg-slate-900/90 text-sky-300 border border-sky-400/40 font-black text-[10px] cursor-pointer shadow"
                                title="Take a crisp native 12MP macro photo"
                              >
                                📸 HD
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  className="hidden"
                                  onChange={(e) => {
                                    handleUploadStripPhoto(e.target.files?.[0] || null, 'ENROLL');
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <label
                                className="shrink-0 px-2 py-1 rounded-full bg-slate-900/90 text-emerald-300 border border-emerald-400/40 font-black text-[10px] cursor-pointer shadow"
                                title="Choose a strip photo from gallery or files"
                              >
                                Upload
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    handleUploadStripPhoto(e.target.files?.[0] || null, 'ENROLL');
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              {liveOcrPreview && (
                                <button
                                  type="button"
                                  onClick={() => void runCameraFirstEnrollScan('')}
                                  className="min-w-0 flex-1 px-2 py-1 rounded-full bg-emerald-400 text-slate-950 font-black text-[10px] shadow-lg truncate text-left"
                                  title="Tap to confirm this detected medicine"
                                >
                                  ✓ {liveOcrPreview}
                                </button>
                              )}
                            </div>
                            {!isScanning && (
                              <button
                                type="button"
                                onClick={() => void runCameraFirstEnrollScan('')}
                                className="pointer-events-auto shrink-0 px-3 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1 shadow-lg"
                              >
                                <ScanLine className="w-3.5 h-3.5" />
                                <span>Scan Now</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {stage === 'SCAN_SHOW_STRIP' && videoDevices.length > 1 && (
                      <div className="flex items-center gap-2 text-[10px] text-slate-300">
                        <span className="font-bold text-slate-400 shrink-0">Camera:</span>
                        <select
                          value={selectedDeviceId}
                          onChange={(e) => void ensureCameraOpen(e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-slate-200 truncate"
                        >
                          {videoDevices.map((d, i) => (
                            <option key={d.deviceId || i} value={d.deviceId}>
                              {d.label || `Camera ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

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
                        {detectedOcrLines.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {detectedOcrLines.slice(0, 4).map((ln, idx) => (
                              <span
                                key={idx}
                                className="px-2 py-0.5 rounded-full bg-slate-900 border border-emerald-500/30 text-[10px] text-emerald-200 truncate max-w-full"
                              >
                                {Math.round(ln.confidence * 100)}% {ln.text}
                              </span>
                            ))}
                          </div>
                        )}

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
                          className={`p-3 rounded-full flex items-center justify-center ${voiceState === 'LISTENING'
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
                        {liveCaption ? `“${liveCaption}”` : voiceNote || 'Speak naturally or use quick buttons above…'}
                      </p>

                      {showTypeInput && (
                        <form onSubmit={handleTypedSubmit} className="w-full flex gap-2">
                          <input
                            type="text"
                            value={typedText}
                            onChange={(e) => setTypedText(e.target.value)}
                            placeholder="Type pill name, nickname, duration, or time…"
                            className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-1.5 text-base text-white focus:outline-none"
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
                className={`rounded-3xl p-3.5 border-2 transition-all ${statusBannerTone === 'ALERT'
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
                <div className="flex items-start justify-between gap-2 mt-1">
                  <p className="text-sm font-bold opacity-95 leading-snug flex-1">{aiMessage}</p>
                  <button
                    type="button"
                    onClick={() => {
                      voiceEngine.unlockAudio();
                      voiceEngine.repeatLastSpoken();
                    }}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-slate-950/85 text-white border border-white/25 text-[11px] font-black"
                    title="Replay nurse voice"
                  >
                    🔊 Replay
                  </button>
                </div>
              </div>

              <div className="relative shrink-0 rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-700 aspect-[16/10]">
                <video
                  ref={bindVideoElement}
                  autoPlay
                  muted
                  playsInline
                  onLoadedMetadata={(e) => {
                    e.currentTarget.play().catch(() => {});
                    if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                  }}
                  onPlaying={(e) => {
                    if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                  }}
                  className={`w-full h-full object-cover ${cameraReady && !annotatedPreview ? 'opacity-100' : 'opacity-0'}`}
                />
                {annotatedPreview && (
                  <img
                    src={annotatedPreview}
                    alt="PP-OCRv4 verified text boxes"
                    className="absolute inset-0 w-full h-full object-contain bg-slate-950"
                  />
                )}
                {!cameraReady && !annotatedPreview && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs gap-2 bg-slate-950/90 p-3 text-center">
                    <Camera className="w-8 h-8 text-amber-400" />
                    <span>{cameraError || 'Camera Ready'}</span>
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void ensureCameraOpen()}
                        className="px-2.5 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs"
                      >
                        Retry Cam
                      </button>
                      <label className="px-2.5 py-1.5 rounded-full bg-sky-400 text-slate-950 font-black text-xs cursor-pointer">
                        📸 HD Photo
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => {
                            handleUploadStripPhoto(e.target.files?.[0] || null, 'VERIFY');
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="px-2.5 py-1.5 rounded-full bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer">
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            handleUploadStripPhoto(e.target.files?.[0] || null, 'VERIFY');
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleTrySampleStripDemo('VERIFY')}
                        className="px-2.5 py-1.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/40 font-black text-xs flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Sample Strip</span>
                      </button>
                    </div>
                  </div>
                )}

                {annotatedPreview && (
                  <button
                    type="button"
                    onClick={() => setAnnotatedPreview('')}
                    className="absolute top-2 right-2 px-2.5 py-1 rounded-full bg-slate-900/90 text-amber-300 border border-amber-400/40 font-black text-[10px]"
                  >
                    Live Cam
                  </button>
                )}

                {(cameraReady || Boolean(annotatedPreview)) && (
                  <div className="absolute bottom-2 inset-x-2.5 flex items-center justify-between gap-1">
                    <label className="px-2.5 py-1.5 rounded-full bg-slate-950/90 text-sky-300 border border-sky-400/40 text-[10px] font-black cursor-pointer">
                      📸 HD
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadStripPhoto(e.target.files?.[0] || null, 'VERIFY');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <label className="px-2.5 py-1.5 rounded-full bg-slate-950/90 text-emerald-300 border border-emerald-400/40 text-[10px] font-black cursor-pointer">
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadStripPhoto(e.target.files?.[0] || null, 'VERIFY');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void verifyMedicineInCamera(true)}
                      className="px-2.5 py-1.5 rounded-full bg-slate-950/85 text-amber-300 border border-amber-400/40 text-[10px] font-black"
                    >
                      Identify?
                    </button>
                  </div>
                )}
              </div>

              {/* Thumb-Friendly Primary Check Strip + I Took It Buttons */}
              <div className="grid grid-cols-5 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    voiceEngine.unlockAudio();
                    void verifyMedicineInCamera(false);
                  }}
                  className="col-span-3 py-3 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>{isScanning ? 'Reading Strip…' : 'Check Strip'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voiceEngine.unlockAudio();
                    void processUserUtterance('I took it', 0.99);
                  }}
                  className="col-span-2 py-3 rounded-2xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1 shadow"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>I Took It</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] font-black">
                <button
                  type="button"
                  onClick={() => {
                    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
                    setFacingMode(nextMode);
                    setSelectedDeviceId('');
                    if (streamRef.current) {
                      streamRef.current.getTracks().forEach((t) => t.stop());
                      streamRef.current = null;
                    }
                    setTimeout(() => void ensureCameraOpen(), 60);
                  }}
                  className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-200 border border-slate-700"
                >
                  ⇄ Flip Cam ({facingMode === 'environment' ? 'Rear' : 'Front'})
                </button>
                <button
                  type="button"
                  onClick={() => setShowJudgeTools((v) => !v)}
                  className="px-2.5 py-1 rounded-full bg-slate-950 text-slate-400 border border-slate-800"
                >
                  Demo Tools {showJudgeTools ? '▴' : '▾'}
                </button>
              </div>

              {showJudgeTools && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black bg-slate-950/70 border border-slate-800 rounded-2xl p-2">
                  <button
                    type="button"
                    onClick={() => {
                      voiceEngine.unlockAudio();
                      const ms = sortMedsByTime(prescriptionsRef.current);
                      const m = ms.find((x) => x.status === 'PENDING') || ms[0];
                      void triggerScheduledReminder(m?.id);
                    }}
                    className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950"
                  >
                    ▶ Simulate wake-up
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTrySampleStripDemo('VERIFY')}
                    className="px-2.5 py-1 rounded-full bg-sky-400 text-slate-950 flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Test Sample Strip</span>
                  </button>
                </div>
              )}

              {alerts.length > 0 && (
                <div
                  className={`rounded-2xl p-2.5 border text-xs space-y-1 ${alerts[0].severity === 'EMERGENCY'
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
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10px] text-emerald-300 font-semibold">
                      Live Push &amp; Alert Ready • {profile.caregiverPhone || 'Caregiver'}
                    </span>
                    {alerts[0].whatsappDeepLink && (
                      <a
                        href={alerts[0].whatsappDeepLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-0.5 rounded bg-emerald-400 text-slate-950 font-black text-[10px] flex items-center gap-1 shrink-0"
                      >
                        <ExternalLink className="w-3 h-3" /> Send WhatsApp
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
                      className={`w-12 h-12 rounded-full shrink-0 flex items-center justify-center ${voiceState === 'LISTENING'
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
                          : voiceNote || 'Say "which pill", "check", "I took it", or "snooze"'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTypeInput((p) => !p)}
                    className="p-2.5 rounded-xl bg-slate-900 text-slate-300 hover:text-amber-300 border border-slate-800 shrink-0"
                  >
                    <Keyboard className="w-5 h-5" />
                  </button>
                </div>

                {showTypeInput && (
                  <form onSubmit={handleTypedSubmit} className="w-full flex gap-2">
                    <input
                      type="text"
                      value={typedText}
                      onChange={(e) => setTypedText(e.target.value)}
                      placeholder='Type "Check", "Retry", or "Goli le liya"…'
                      className="flex-1 bg-slate-950 border border-amber-400/50 rounded-xl px-3 py-1.5 text-base text-white focus:outline-none"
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
            className="grid grid-cols-3 border-t border-slate-800 bg-slate-950/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
          >
            <button
              type="button"
              onClick={() => {
                voiceEngine.unlockAudio();
                void bedsidePresence.requestMotionPermission();
                setActiveTab('COMPANION');
                setStage('PATIENT_HOME');
                voiceEngine.startListening();
              }}
              className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${activeTab === 'COMPANION' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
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
              className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${activeTab === 'SETUP' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
                }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Setup / Scan</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('CARE_PLAN')}
              className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[10px] font-black transition-colors ${activeTab === 'CARE_PLAN' ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400'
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
