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

  private initRecognition(SpeechRecognitionCtor: any) {
    this.recognition = new SpeechRecognitionCtor();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = this.language;

    this.recognition.onstart = () => {
      this.isListening = true;
      if (!this.isSpeaking) {
        this.onStatusCallback?.('LISTENING', 'Listening… speak naturally');
      }
    };

    this.recognition.onresult = (event: any) => {
      // Ignore any acoustic echo while the AI mouth is speaking
      if (this.isSpeaking) return;

      let interimTranscript = '';
      let finalTranscript = '';
      let rawConfidence = 0.91;

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const res = event.results[i];
        const text = res[0]?.transcript || '';
        const conf =
          typeof res[0]?.confidence === 'number' && res[0].confidence > 0
            ? res[0].confidence
            : 0.91;
        rawConfidence = conf;
        if (res.isFinal) {
          finalTranscript += text;
        } else {
          interimTranscript += text;
        }
      }

      const textToEmit = (finalTranscript || interimTranscript).trim();
      if (textToEmit) {
        this.onResultCallback?.({
          transcript: textToEmit,
          confidence: Number(Math.min(0.99, Math.max(0.5, rawConfidence)).toFixed(2)),
          isFinal: Boolean(finalTranscript),
          language: this.language,
        });
      }
    };

    this.recognition.onerror = (event: any) => {
      const err = event?.error || 'unknown';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.shouldKeepListening = false;
        this.isListening = false;
        this.onStatusCallback?.(
          'IDLE',
          'Microphone blocked — allow mic permission in Chrome address bar'
        );
      }
    };

    this.recognition.onend = () => {
      this.isListening = false;
      if (this.shouldKeepListening && !this.isSpeaking) {
        setTimeout(() => {
          if (this.shouldKeepListening && !this.isSpeaking && !this.isListening) {
            try {
              this.recognition.start();
            } catch {
              // Ignore rapid restart race
            }
          }
        }, 250);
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

  /**
   * Plays a gentle or urgent acoustic chime (audible from another room).
   */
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
        gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + idx * 0.2 + 0.04);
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

  /**
   * Core Hands-Free Turn-Taking Loop (Mouth -> Ears):
   * Pauses microphone so AI doesn't hear itself, speaks clearly, then AUTOMATICALLY
   * re-opens the microphone the instant speaking ends!
   */
  public speakAndListen(
    text: string,
    langOverride?: SupportedLanguage,
    keepListeningAfter = true
  ): Promise<void> {
    this.lastSpokenText = text;
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (keepListeningAfter) this.startListening();
        resolve();
        return;
      }

      // Pause mic while AI speaks to prevent echo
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
        utterance.rate = 0.92;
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
