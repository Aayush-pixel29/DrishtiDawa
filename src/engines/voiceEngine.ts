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
  private onResultCallback: VoiceCallback | null = null;
  private onStatusCallback: StatusCallback | null = null;
  private isSupported = false;

  // Snappy Silence-Window Utterance Accumulator (tuned for iOS Safari & Chrome)
  private committedBuffer = '';
  private interimBuffer = '';
  private lastConfidence = 0.91;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private patienceMs = IS_IOS ? 1300 : 1500;

  constructor() {
    if (typeof window !== 'undefined') {
      const SpeechRecognitionCtor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognitionCtor) {
        this.isSupported = true;
        this.initRecognition(SpeechRecognitionCtor);
      }
    }
  }

  private clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private resetBuffers() {
    this.clearSilenceTimer();
    this.committedBuffer = '';
    this.interimBuffer = '';
  }

  private scheduleFlush() {
    this.clearSilenceTimer();
    this.silenceTimer = setTimeout(() => {
      this.flushNow();
    }, this.patienceMs);
  }

  public flushNow() {
    this.clearSilenceTimer();
    const fullText = `${this.committedBuffer} ${this.interimBuffer}`.replace(/\s+/g, ' ').trim();
    if (!fullText || this.isSpeaking) return;

    this.committedBuffer = '';
    this.interimBuffer = '';

    this.onResultCallback?.({
      transcript: fullText,
      confidence: Number(Math.min(0.99, Math.max(0.5, this.lastConfidence)).toFixed(2)),
      isFinal: true,
      language: this.language,
    });
  }

  public setPatienceMs(ms: number) {
    this.patienceMs = IS_IOS
      ? Math.max(1000, Math.min(2000, ms))
      : Math.max(1100, Math.min(2500, ms));
  }

  private initRecognition(SpeechRecognitionCtor: any) {
    this.recognition = new SpeechRecognitionCtor();
    // iOS Safari works much more reliably with continuous = false + gentle auto-restart
    this.recognition.continuous = !IS_IOS;
    this.recognition.interimResults = true;
    this.recognition.lang = this.language;

    this.recognition.onstart = () => {
      this.isListening = true;
      if (!this.isSpeaking) {
        this.onStatusCallback?.('LISTENING', 'Listening live… speak naturally');
      }
    };

    this.recognition.onresult = (event: any) => {
      if (this.isSpeaking) return;

      let newInterim = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const res = event.results[i];
        const text = (res[0]?.transcript || '').trim();
        const conf =
          typeof res[0]?.confidence === 'number' && res[0].confidence > 0
            ? res[0].confidence
            : 0.91;
        this.lastConfidence = conf;

        if (res.isFinal) {
          if (text) {
            this.committedBuffer = `${this.committedBuffer} ${text}`.replace(/\s+/g, ' ').trim();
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
        this.scheduleFlush();
      }
    };

    this.recognition.onerror = (event: any) => {
      const err = event?.error || 'unknown';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.shouldKeepListening = false;
        this.isListening = false;
        this.onStatusCallback?.(
          'IDLE',
          'Mic blocked — allow microphone or tap Type below'
        );
      }
    };

    this.recognition.onend = () => {
      this.isListening = false;
      // On iOS Safari, flush any accumulated utterance cleanly when mic ends naturally
      if (IS_IOS && (this.committedBuffer || this.interimBuffer) && !this.isSpeaking) {
        this.flushNow();
        return;
      }

      if (this.shouldKeepListening && !this.isSpeaking) {
        setTimeout(() => {
          if (this.shouldKeepListening && !this.isSpeaking && !this.isListening) {
            try {
              this.recognition.lang = this.language;
              this.recognition.start();
            } catch {
              // Ignore rapid restart race
            }
          }
        }, 220);
      } else if (!this.isSpeaking) {
        this.onStatusCallback?.('IDLE');
      }
    };
  }

  public setLanguage(lang: SupportedLanguage) {
    this.language = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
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

  public startListening() {
    if (!this.recognition) {
      this.onStatusCallback?.('IDLE', 'Browser mic unavailable — use Type mode');
      return;
    }
    this.shouldKeepListening = true;
    if (!this.isListening && !this.isSpeaking) {
      try {
        this.recognition.lang = this.language;
        this.recognition.start();
      } catch {
        // Ignore if already running
      }
    }
  }

  public stopListening() {
    this.shouldKeepListening = false;
    this.resetBuffers();
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore
      }
    }
    this.isListening = false;
    if (!this.isSpeaking) {
      this.onStatusCallback?.('IDLE');
    }
  }

  public playChime(urgent = false): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const notes = urgent ? [880, 987.77, 880, 1174.66] : [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = urgent ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.18);

        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.32, ctx.currentTime + idx * 0.18 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.18 + 0.16);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.18);
        osc.stop(ctx.currentTime + idx * 0.18 + 0.18);
      });
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  /**
   * Speaks aloud in the active language (hi-IN / mr-IN / en-IN) and automatically re-opens mic after.
   */
  public speakAndListen(
    text: string,
    langOverride?: SupportedLanguage,
    keepListeningAfter = true
  ): Promise<void> {
    this.lastSpokenText = text;
    if (langOverride) this.language = langOverride;
    this.resetBuffers();

    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (keepListeningAfter) this.startListening();
        resolve();
        return;
      }

      this.isSpeaking = true;
      if (this.recognition && this.isListening) {
        try {
          this.recognition.stop();
        } catch {
          // Ignore
        }
      }
      this.onStatusCallback?.('SPEAKING', 'DrishtiDawa speaking…');

      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        this.isSpeaking = false;
        if (keepListeningAfter) {
          this.shouldKeepListening = true;
          this.startListening();
        } else {
          this.onStatusCallback?.('IDLE');
        }
        resolve();
      };

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = this.language;
        utterance.rate = 0.94;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        // Pick best matching native voice (Hindi / Marathi / Indian English) if available
        const voices = window.speechSynthesis.getVoices?.() || [];
        const targetPrefix = this.language.toLowerCase();
        const bestVoice =
          voices.find((v) => v.lang.toLowerCase() === targetPrefix) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix.split('-')[0]));
        if (bestVoice) utterance.voice = bestVoice;

        utterance.onend = finish;
        utterance.onerror = finish;
        window.speechSynthesis.speak(utterance);

        // Safety fallback timeout in case iOS Safari drops onend event
        const fallbackMs = Math.max(3500, Math.min(14000, text.length * 85));
        setTimeout(finish, fallbackMs);
      } catch {
        finish();
      }
    });
  }

  public repeatLastSpoken() {
    if (this.lastSpokenText) {
      void this.speakAndListen(this.lastSpokenText, this.language, true);
    }
  }
}

export const voiceEngine = new VoiceEngine();
