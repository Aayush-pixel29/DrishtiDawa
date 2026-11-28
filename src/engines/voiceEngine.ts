export type SupportedLanguage = 'en-IN' | 'mr-IN' | 'hi-IN';

export interface VoiceRecognitionEventPayload {
  transcript: string;
  confidence: number;
  isFinal: boolean;
  language: SupportedLanguage;
}

type VoiceCallback = (payload: VoiceRecognitionEventPayload) => void;
type StatusCallback = (state: 'IDLE' | 'LISTENING' | 'SPEAKING', note?: string) => void;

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

  // Silence-Window Utterance Accumulator (prevents cutting off slow/elderly speech & phone/email)
  private committedBuffer = '';
  private interimBuffer = '';
  private lastConfidence = 0.91;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private patienceMs = 2400;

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
    this.patienceMs = Math.max(1200, Math.min(5000, ms));
  }

  private initRecognition(SpeechRecognitionCtor: any) {
    this.recognition = new SpeechRecognitionCtor();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = this.language;

    this.recognition.onstart = () => {
      this.isListening = true;
      if (!this.isSpeaking) {
        this.onStatusCallback?.('LISTENING', 'Listening patiently… take your time');
      }
    };

    this.recognition.onresult = (event: any) => {
      // Ignore acoustic echo while AI is speaking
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
        // Emit live interim text to screen immediately, but wait for silence window before committing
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
          'Microphone blocked — allow mic permission in browser address bar'
        );
      }
    };

    this.recognition.onend = () => {
      this.isListening = false;
      // Preserve committedBuffer across Chrome's automatic restarts!
      if (this.shouldKeepListening && !this.isSpeaking) {
        setTimeout(() => {
          if (this.shouldKeepListening && !this.isSpeaking && !this.isListening) {
            try {
              this.recognition.start();
            } catch {
              // Ignore rapid restart race
            }
          }
        }, 200);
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
      this.onStatusCallback?.('IDLE', 'Browser speech recognition unavailable');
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
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.2);

        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.2);
        gain.gain.exponentialRampToValueAtTime(0.32, ctx.currentTime + idx * 0.2 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.2 + 0.18);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.2);
        osc.stop(ctx.currentTime + idx * 0.2 + 0.2);
      });
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  public speakAndListen(
    text: string,
    langOverride?: SupportedLanguage,
    keepListeningAfter = true
  ): Promise<void> {
    this.lastSpokenText = text;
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
      this.onStatusCallback?.('SPEAKING', 'DrishtiDawa is speaking…');

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = langOverride || this.language;
        utterance.rate = 0.91;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        const finish = () => {
          this.isSpeaking = false;
          if (keepListeningAfter) {
            this.shouldKeepListening = true;
            this.startListening();
          } else {
            this.onStatusCallback?.('IDLE');
          }
          resolve();
        };

        utterance.onend = finish;
        utterance.onerror = finish;
        window.speechSynthesis.speak(utterance);
      } catch {
        this.isSpeaking = false;
        if (keepListeningAfter) this.startListening();
        resolve();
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
