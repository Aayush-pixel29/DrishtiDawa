import { scoreAgainstVocabulary } from './medicalVocabulary';
import { formatTextForNaturalSpeech } from './indicNormalizer';

export type SupportedLanguage = 'en-IN' | 'hi-IN' | 'mr-IN';

export interface VoiceRecognitionEventPayload {
  transcript: string;
  confidence: number;
  isFinal: boolean;
  language: SupportedLanguage;
}

type VoiceCallback = (payload: VoiceRecognitionEventPayload) => void;
type StatusCallback = (state: 'IDLE' | 'LISTENING' | 'SPEAKING', note?: string) => void;

const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export class VoiceEngine {
  private recognition: any = null;
  private language: SupportedLanguage = 'en-IN';
  private isListening = false;
  private isSpeaking = false;
  private shouldKeepListening = false;
  private lastSpokenText = '';
  private expectedVocabulary: string[] = [];
  private onResultCallback: VoiceCallback | null = null;
  private onStatusCallback: StatusCallback | null = null;
  private isSupported = false;

  // Balanced utterance buffer (650ms final-grace + 1200ms/1300ms patience so natural pauses never rush ahead)
  private committedBuffer = '';
  private interimBuffer = '';
  private committedResultIndices = new Set<number>();
  private lastConfidence = 0.91;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private patienceMs = IS_IOS ? 1200 : 1300;
  private lastStartAt = 0;
  private fastFailStreak = 0;
  private ignoreUntilMs = 0; // 300ms post-TTS echo guard so AI never hears its own tail voice!
  private speechPrimed = false;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private ttsKeepAliveTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      const SpeechRecognitionCtor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognitionCtor) {
        this.isSupported = true;
        this.initRecognition(SpeechRecognitionCtor);
      }
      this.probeNeuralTtsOnce();
    }
  }

  public setExpectedVocabulary(vocab: string[]) {
    this.expectedVocabulary = vocab;
  }

  public setPatienceMs(ms: number) {
    this.patienceMs = IS_IOS
      ? Math.max(850, Math.min(2200, ms))
      : Math.max(850, Math.min(2400, ms));
  }

  private clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  public resetBuffers() {
    this.clearSilenceTimer();
    this.committedBuffer = '';
    this.interimBuffer = '';
    this.committedResultIndices.clear();
  }

  private scheduleFlush(delayMs?: number) {
    this.clearSilenceTimer();
    this.silenceTimer = setTimeout(() => {
      this.flushNow(false);
    }, delayMs ?? this.patienceMs);
  }

  public flushNow(manual = true): boolean {
    this.clearSilenceTimer();
    const fullText = `${this.committedBuffer} ${this.interimBuffer}`.replace(/\s+/g, ' ').trim();
    if (!fullText || this.isSpeaking) return false;

    const hadInterim = Boolean(this.interimBuffer.trim());
    this.committedBuffer = '';
    this.interimBuffer = '';
    this.committedResultIndices.clear();

    // If user manually tapped to flush while interim words were still open, abort current Web Speech session
    // so the browser does not re-emit the same final segment 400ms later!
    if (manual && hadInterim && this.recognition && this.isListening) {
      this.ignoreUntilMs = Date.now() + 260;
      try {
        this.recognition.abort();
      } catch {
        // onend will restart cleanly
      }
    }

    this.onResultCallback?.({
      transcript: fullText,
      confidence: Number(Math.min(0.99, Math.max(0.5, this.lastConfidence)).toFixed(2)),
      isFinal: true,
      language: this.language,
    });
    return true;
  }

  /**
   * Picks the best alternative from Web Speech's N-best list using contextual medical vocabulary.
   */
  private pickBestAlternative(resultList: any): { text: string; conf: number } {
    let bestText = (resultList[0]?.transcript || '').trim();
    let bestConf =
      typeof resultList[0]?.confidence === 'number' && resultList[0].confidence > 0
        ? resultList[0].confidence
        : 0.91;

    if (!this.expectedVocabulary.length || resultList.length <= 1) {
      return { text: bestText, conf: bestConf };
    }

    let bestScore = scoreAgainstVocabulary(bestText, this.expectedVocabulary);
    for (let k = 1; k < resultList.length; k++) {
      const altText = (resultList[k]?.transcript || '').trim();
      if (!altText) continue;
      const altScore = scoreAgainstVocabulary(altText, this.expectedVocabulary);
      if (altScore > bestScore) {
        bestScore = altScore;
        bestText = altText;
        const c = resultList[k]?.confidence;
        if (typeof c === 'number' && c > 0) bestConf = c;
      }
    }
    return { text: bestText, conf: bestConf };
  }

  private initRecognition(SpeechRecognitionCtor: any) {
    this.recognition = new SpeechRecognitionCtor();
    this.recognition.continuous = !IS_IOS;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 5;
    this.recognition.lang = this.language;

    this.recognition.onstart = () => {
      this.isListening = true;
      this.lastStartAt = Date.now();
      this.committedResultIndices.clear();
      if (!this.isSpeaking) {
        this.onStatusCallback?.('LISTENING', 'Listening live — speak now');
      }
    };

    this.recognition.onresult = (event: any) => {
      // Discard acoustic echo while AI is speaking OR during 350ms post-TTS echo guard
      if (this.isSpeaking || Date.now() < this.ignoreUntilMs) return;
      this.fastFailStreak = 0;

      let newInterim = '';
      let sawNewFinal = false;
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const res = event.results[i];
        const { text, conf } = this.pickBestAlternative(res);
        this.lastConfidence = conf;

        if (res.isFinal) {
          // Deduplicate Android Chrome continuous=true repeated resultIndex emissions
          if (!this.committedResultIndices.has(i)) {
            this.committedResultIndices.add(i);
            if (text) {
              this.committedBuffer = `${this.committedBuffer} ${text}`.replace(/\s+/g, ' ').trim();
              sawNewFinal = true;
            }
          }
        } else {
          newInterim = `${newInterim} ${text}`.replace(/\s+/g, ' ').trim();
        }
      }

      this.interimBuffer = newInterim;
      const liveCombined = `${this.committedBuffer} ${this.interimBuffer}`.replace(/\s+/g, ' ').trim();

      if (liveCombined) {
        this.onResultCallback?.({
          transcript: liveCombined,
          confidence: Number(Math.min(0.99, Math.max(0.5, this.lastConfidence)).toFixed(2)),
          isFinal: false,
          language: this.language,
        });
        // Balanced final-grace flush: commit in 650ms so natural mid-sentence pauses are never cut off!
        const flushDelay = sawNewFinal && !newInterim ? Math.min(650, this.patienceMs) : this.patienceMs;
        this.scheduleFlush(flushDelay);
      }
    };

    this.recognition.onerror = (event: any) => {
      const err = event?.error || 'unknown';
      if (err === 'network') {
        this.fastFailStreak++;
        if (this.fastFailStreak >= 3) {
          this.shouldKeepListening = false;
        }
        this.isListening = false;
        this.onStatusCallback?.('IDLE', 'Speech service unreachable (needs internet) — use Type mode');
      } else if (err === 'audio-capture') {
        this.shouldKeepListening = false;
        this.isListening = false;
        this.onStatusCallback?.('IDLE', 'No microphone found — use Type mode');
      }
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.shouldKeepListening = false;
        this.isListening = false;
        this.onStatusCallback?.('IDLE', 'Mic blocked — allow microphone or tap Type');
      }
    };

    this.recognition.onend = () => {
      this.isListening = false;
      if ((this.committedBuffer || this.interimBuffer) && !this.isSpeaking) {
        this.flushNow(false);
      }

      if (this.shouldKeepListening && !this.isSpeaking) {
        // Fast restart (40ms) removes dead air, with exponential backoff on repeated fast failures.
        this.fastFailStreak = Date.now() - this.lastStartAt < 1000 ? this.fastFailStreak + 1 : 0;
        const restartDelay = this.fastFailStreak > 2 ? Math.min(5000, 500 * this.fastFailStreak) : 40;
        setTimeout(() => {
          if (this.shouldKeepListening && !this.isSpeaking && !this.isListening) {
            this.tryStartRecognition(0);
          }
        }, restartDelay);
      } else if (!this.isSpeaking) {
        this.onStatusCallback?.('IDLE');
      }
    };
  }

  public setLanguage(lang: SupportedLanguage) {
    const changed = this.language !== lang;
    this.language = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
      // Restart active recognizer immediately so Chrome switches acoustic model (en-IN <-> hi-IN <-> mr-IN)
      if (changed && this.isListening && !this.isSpeaking) {
        try {
          this.recognition.stop();
        } catch {
          // onend will restart with new lang
        }
      }
    }
  }

  /**
   * Synchronous user-gesture audio unlock for iOS Safari & Android Chrome
   * (unlocks AudioContext + HTMLAudioElement + speechSynthesis).
   */
  public unlockAudio() {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!this.chimeCtx || this.chimeCtx.state === 'closed') {
          this.chimeCtx = new AudioCtx();
        }
        if (this.chimeCtx && this.chimeCtx.state === 'suspended') {
          this.chimeCtx.resume().catch(() => {});
        }
      }
      // Pre-create & truly unlock a single reusable HTMLAudioElement inside the user gesture (required by iOS Home Screen PWA!)
      if (!this.sharedAudioEl) {
        const a = new Audio();
        a.setAttribute('playsinline', 'true');
        // Tiny 44-byte silent WAV unlocks iOS Safari media playback for future async /api/tts MP3s
        a.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        a.play().catch(() => {});
        this.sharedAudioEl = a;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices?.();
        if (!this.speechPrimed) {
          this.speechPrimed = true;
          try {
            const primer = new SpeechSynthesisUtterance(' ');
            primer.volume = 0;
            primer.rate = 10;
            window.speechSynthesis.speak(primer);
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
  }

  public getLanguage(): SupportedLanguage {
    return this.language;
  }

  public isWebSpeechSupported(): boolean {
    return this.isSupported;
  }

  public onResult(cb: VoiceCallback) {
    this.onResultCallback = cb;
  }

  public onStatusChange(cb: StatusCallback) {
    this.onStatusCallback = cb;
  }

  public playAttentionChime(rounds = 3): void {
    this.clearChimeTimers();
    for (let r = 0; r < rounds; r++) {
      const tid = setTimeout(() => this.playChime(true), r * 850);
      this.chimeTimers.push(tid);
    }
  }

  private clearChimeTimers() {
    while (this.chimeTimers.length) {
      clearTimeout(this.chimeTimers.pop()!);
    }
  }

  public startListening() {
    if (!this.recognition) {
      this.onStatusCallback?.('IDLE', 'Browser mic unavailable — use Type mode');
      return;
    }
    this.shouldKeepListening = true;
    this.tryStartRecognition(0);
  }

  private tryStartRecognition(attempt: number) {
    if (!this.recognition || this.isListening || this.isSpeaking || !this.shouldKeepListening) return;
    if (attempt >= 5) {
      this.shouldKeepListening = false;
      this.onStatusCallback?.('IDLE', 'Mic paused — tap Mic or use Type mode');
      return;
    }
    try {
      this.recognition.lang = this.language;
      this.recognition.start();
    } catch {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      if (this.shouldKeepListening && !this.isSpeaking) {
        const delay = Math.min(1200, 180 * (attempt + 1));
        setTimeout(() => this.tryStartRecognition(attempt + 1), delay);
      }
    }
  }

  /**
   * Instant barge-in: user taps the orb while AI is speaking to cut TTS and start listening immediately.
   */
  private speechToken = 0;
  private chimeCtx: AudioContext | null = null;
  private chimeTimers: ReturnType<typeof setTimeout>[] = [];
  private sharedAudioEl: HTMLAudioElement | null = null;
  private activeTtsAudio: HTMLAudioElement | null = null;
  private activeTtsObjectUrl: string | null = null;
  private activeSpeakResolve: (() => void) | null = null;
  private neuralTtsAvailable: boolean | null = null;

  private probeNeuralTtsOnce() {
    if (this.neuralTtsAvailable !== null || typeof fetch === 'undefined') return;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1200);
    fetch('/api/health', { signal: ctrl.signal })
      .then(async (res) => {
        clearTimeout(t);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json();
          this.neuralTtsAvailable = data?.tts === 'edge-neural-indian';
          return;
        }
        this.neuralTtsAvailable = false;
      })
      .catch(() => {
        clearTimeout(t);
        this.neuralTtsAvailable = false;
      });
  }

  private clearTtsKeepAlive() {
    if (this.ttsKeepAliveTimer) {
      clearInterval(this.ttsKeepAliveTimer);
      this.ttsKeepAliveTimer = null;
    }
  }

  private stopActiveTtsAudio() {
    this.clearTtsKeepAlive();
    this.activeUtterance = null;
    if (this.activeTtsAudio) {
      try {
        this.activeTtsAudio.onended = null;
        this.activeTtsAudio.onerror = null;
        this.activeTtsAudio.pause();
        this.activeTtsAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeTtsAudio = null;
    }
    if (this.activeTtsObjectUrl) {
      try {
        URL.revokeObjectURL(this.activeTtsObjectUrl);
      } catch {
        // ignore
      }
      this.activeTtsObjectUrl = null;
    }
    if (this.activeSpeakResolve) {
      const done = this.activeSpeakResolve;
      this.activeSpeakResolve = null;
      done();
    }
  }

  public interruptAndListen() {
    this.speechToken++;
    this.clearChimeTimers();
    this.unlockAudio();
    this.stopActiveTtsAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.isSpeaking = false;
    this.ignoreUntilMs = Date.now() + 200;
    this.resetBuffers();
    this.shouldKeepListening = true;
    this.startListening();
  }

  public stopListening() {
    this.speechToken++;
    this.clearChimeTimers();
    this.stopActiveTtsAudio();
    this.shouldKeepListening = false;
    this.isSpeaking = false;
    this.resetBuffers();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore
      }
    }
    this.isListening = false;
    this.onStatusCallback?.('IDLE');
  }

  public playChime(urgent = false): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.chimeCtx || this.chimeCtx.state === 'closed') {
        this.chimeCtx = new AudioCtx();
      }
      const ctx = this.chimeCtx!;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const notes = urgent ? [880, 987.77, 880, 1174.66] : [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = urgent ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.16);

        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(urgent ? 0.48 : 0.34, ctx.currentTime + idx * 0.16 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.14);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.16);
        osc.stop(ctx.currentTime + idx * 0.16 + 0.16);
      });
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  /**
   * Humanized Indian Neural TTS (/api/tts: Neerja en-IN, Swara hi-IN/Hinglish, Aarohi mr-IN)
   * with strict half-duplex echo lock & automatic offline browser speechSynthesis fallback.
   */
  public speakAndListen(
    text: string,
    langOverride?: SupportedLanguage,
    keepListeningAfter = true
  ): Promise<void> {
    const token = ++this.speechToken;
    this.lastSpokenText = text;
    if (langOverride) this.language = langOverride;
    const spokenText = formatTextForNaturalSpeech(text, this.language);
    this.resetBuffers();
    this.stopActiveTtsAudio();

    return new Promise((resolve) => {
      if (typeof window === 'undefined') {
        resolve();
        return;
      }

      this.isSpeaking = true;
      // Strict half-duplex echo lock on ALL platforms: abort mic while nurse speaks so tail audio never self-triggers!
      if (this.recognition && this.isListening) {
        try {
          this.recognition.abort();
        } catch {
          // Ignore
        }
      }
      this.onStatusCallback?.('SPEAKING', 'DrishtiDawa speaking…');

      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        if (this.activeSpeakResolve === finish) {
          this.activeSpeakResolve = null;
        }
        this.stopActiveTtsAudio();
        if (token !== this.speechToken) {
          resolve();
          return;
        }
        this.isSpeaking = false;
        this.ignoreUntilMs = Date.now() + 300;
        this.resetBuffers();
        if (keepListeningAfter) {
          this.shouldKeepListening = true;
          // NEVER fake 'LISTENING' before recognition.onstart actually fires!
          if (this.isListening) {
            this.onStatusCallback?.('LISTENING', 'Listening live — speak now');
          } else {
            this.onStatusCallback?.('IDLE', 'Tap Mic to speak');
            setTimeout(() => {
              if (token === this.speechToken && this.shouldKeepListening && !this.isSpeaking && !this.isListening) {
                this.tryStartRecognition(0);
              }
            }, 60);
          }
        } else {
          this.shouldKeepListening = false;
          this.isListening = false;
          this.onStatusCallback?.('IDLE');
        }
        resolve();
      };
      this.activeSpeakResolve = finish;

      let fallbackStarted = false;
      const speakWithBrowserFallback = (sync = false) => {
        if (fallbackStarted || resolved || token !== this.speechToken) return;
        fallbackStarted = true;
        if (!('speechSynthesis' in window)) {
          finish();
          return;
        }
        const runSpeak = () => {
          if (resolved || token !== this.speechToken) return;
          const utterance = new SpeechSynthesisUtterance(spokenText);
          utterance.lang = this.language;
          utterance.rate = 0.96;
          utterance.pitch = 1.0;
          utterance.volume = 1.0;

          const voices = window.speechSynthesis.getVoices?.() || [];
          const targetPrefix = this.language.toLowerCase();
          const langBase = targetPrefix.split('-')[0];
          const exactVoices = voices.filter((v) => v.lang.toLowerCase() === targetPrefix);
          const baseVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(langBase));
          const pool = exactVoices.length ? exactVoices : baseVoices;
          const preferredIndianFemale = pool.find((v) =>
            /neerja|swara|aarohi|heera|kalpana|lekha|veena|google हिन्दी|google मराठी|indian|female/i.test(
              v.name
            )
          );
          const bestVoice = preferredIndianFemale || pool[0];
          if (bestVoice) utterance.voice = bestVoice;

          this.activeUtterance = utterance;
          utterance.onend = finish;
          utterance.onerror = finish;
          window.speechSynthesis.speak(utterance);

          // Chrome desktop 15s speechSynthesis silence bug keep-alive (skip on Android Chrome where pause/resume stutters)
          const isAndroid = /Android/i.test(navigator.userAgent);
          this.clearTtsKeepAlive();
          if (!IS_IOS && !isAndroid) {
            this.ttsKeepAliveTimer = setInterval(() => {
              if (resolved || token !== this.speechToken) {
                this.clearTtsKeepAlive();
                return;
              }
              if (window.speechSynthesis.speaking) {
                try {
                  window.speechSynthesis.pause();
                  window.speechSynthesis.resume();
                } catch {
                  // ignore
                }
              }
            }, 4000);
          }

          // On iOS Safari, window.speechSynthesis.speaking frequently reports false even while speaking aloud —
          // NEVER kill speech early at 2.5s! Wait for utterance.onend with a generous ceiling instead.
          const maxWaitMs = Math.max(12000, spokenText.length * 115);
          if (IS_IOS) {
            setTimeout(() => {
              if (!resolved && token === this.speechToken) finish();
            }, maxWaitMs);
          } else {
            const startedAt = Date.now();
            const fallbackMs = Math.max(4000, spokenText.length * 80);
            const watchdog = () => {
              if (resolved || token !== this.speechToken) return;
              const stuck = Date.now() - startedAt > maxWaitMs;
              if (!stuck && window.speechSynthesis.speaking) {
                setTimeout(watchdog, 1200);
                return;
              }
              finish();
            };
            setTimeout(watchdog, fallbackMs);
          }
        };
        try {
          if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            window.speechSynthesis.cancel();
          }
          if (sync) {
            runSpeak();
          } else {
            setTimeout(runSpeak, 40);
          }
        } catch {
          finish();
        }
      };

      // Probe /api/health JSON once; if backend is not confirmed (e.g. Firebase Hosting),
      // speak synchronously via browser TTS inside user gesture so iOS Safari never mutes or delays 5.5s!
      this.probeNeuralTtsOnce();
      if (this.neuralTtsAvailable !== true) {
        speakWithBrowserFallback(true);
        return;
      }

      const ctrl = new AbortController();
      const fetchTimer = setTimeout(() => ctrl.abort(), 2200);
      fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, lang: this.language }),
        signal: ctrl.signal,
      })
        .then(async (res) => {
          clearTimeout(fetchTimer);
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('audio/') || resolved || token !== this.speechToken) {
            if (!ct.includes('audio/')) this.neuralTtsAvailable = false;
            speakWithBrowserFallback(false);
            return;
          }
          this.neuralTtsAvailable = true;
          const blob = await res.blob();
          if (!blob.size || resolved || token !== this.speechToken) {
            speakWithBrowserFallback(false);
            return;
          }
          const url = URL.createObjectURL(blob);
          this.activeTtsObjectUrl = url;
          const audio = this.sharedAudioEl || new Audio();
          audio.src = url;
          this.activeTtsAudio = audio;
          const audioWatchdog = setTimeout(() => {
            if (!resolved && token === this.speechToken) finish();
          }, Math.max(14000, spokenText.length * 140));
          audio.onended = () => {
            clearTimeout(audioWatchdog);
            finish();
          };
          audio.onerror = () => {
            clearTimeout(audioWatchdog);
            this.stopActiveTtsAudio();
            speakWithBrowserFallback(false);
          };
          audio.play().catch(() => {
            clearTimeout(audioWatchdog);
            this.stopActiveTtsAudio();
            speakWithBrowserFallback(false);
          });
        })
        .catch(() => {
          clearTimeout(fetchTimer);
          speakWithBrowserFallback(false);
        });
    });
  }

  public repeatLastSpoken() {
    if (this.lastSpokenText) {
      void this.speakAndListen(this.lastSpokenText, this.language, true);
    }
  }
}

export const voiceEngine = new VoiceEngine();
