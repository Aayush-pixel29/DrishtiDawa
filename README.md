# DrishtiDawa (दृष्टि-दवा) — Voice-First & Camera Medication Companion for India

**DrishtiDawa** is a mobile-first, voice-driven medication and symptom companion designed for elderly post-stroke survivors, hand-disabled patients, and their working family caregivers in India.

- **Theme**: **Healthcare Access** (overlapping with **Everyday Access for All**)
- **Zero-Key Startup**: Runs directly via `docker compose up --build` on port `3000` (`http://localhost:3000`) with **zero secret keys** and **no `.env` file required**.
- **Live HTTPS Link (Firebase Hosting)**: **https://drishti-dawa-app.web.app**
- **Selectable-Text Pitch Deck PDF**: **http://localhost:3000/pitch-deck.html** (and **https://drishti-dawa-app.web.app/pitch-deck.html**)

---

## 1. One-Command Verification (`docker compose up`)

```bash
git clone https://github.com/Aayush-pixel29/DrishtiDawa.git
cd DrishtiDawa
docker compose up --build
```

Open **http://localhost:3000** in Chrome or Edge.
- **No login wall** and **no `.env` file required**.
- **No webcam required to evaluate**: When no camera is available, DrishtiDawa displays a built-in simulated tabletop strip frame so judges can still test scanning and verification.

### Run Locally (Node.js 20+)
```bash
npm ci
npm run dev
```

---

## 2. How the Running App Works (Exact End-to-End Flow)

1. **Welcome (`WELCOME`)**:
   - Tap **"Tap to Begin"** once to arm browser audio and microphone permissions (browser security requires one initial user gesture).
2. **Voice-Guided Caregiver Setup (`SETUP_WHO` → `SETUP_CONDITION` → `SETUP_CONTACT`)**:
   - Auto-detects **English, Hindi/Hinglish, and Marathi** mid-conversation and responds in the matching language.
   - Uses 5-alternative contextual medical scoring (`medicalVocabulary.ts`) + phonetic rescue (e.g., `"palace is"` → `Paralysis`) and a Wispr-style transcript cleaner for spoken phone numbers and Gmail addresses.
   - Includes a **5% fallback keyboard icon** so users can type if microphone permissions are unavailable.
3. **Camera-First Generic Medicine Enrollment (`SCAN_SHOW_STRIP` → `SCAN_ASK_TIME` → `SCAN_ASK_MORE`)**:
   - Captures a **4-frame sharpest burst** (`ocrEngine.ts`), crops to the guide box, stretches contrast, auto-inverts dark foil print, and reads the label with a persistent **Tesseract.js v7** worker.
   - Identifies generic salts and **WHO INN drug naming stems** (`drugIntelligence.ts`) on **any** medicine strip (no hardcoded brand lock-in), explains the medicine's purpose and safety note aloud, and asks for the daily schedule.
4. **Bedside Patient Companion (`PATIENT_HOME`)**:
   - **Real Clock-Driven Reminders** (`scheduler.ts`) + **Screen Wake Lock** keep the bedside view ready and chime at each scheduled time once armed (with a **"Simulate wake-up"** pill for instant judge testing).
   - **Strict `< 0.70` Zero-Guess Safety Rule**:
     - Colour-only strip matches without readable label text never auto-confirm (capped at `<= 0.65` confidence and gated behind a strict **Yes / No** confirmation loop).
     - A **"Noisy room"** toggle forces speech confidence to `52%` so evaluators can verify the `< 0.70` safety lock live.
     - Wrong-pill salt or strip-colour conflicts trigger an urgent red **STOP** warning and alert the caregiver.
   - **Caregiver Alerts**: Logs dose confirmations and urgent symptoms (`"chakkar"`, `"dizzy"`, `"pain"`) and surfaces one-tap **WhatsApp (`wa.me`)** and **Email (`mailto:`)** escalation cards.

---

## 3. Honest Technical & Operational Notes

- **Zero API Keys Required (Not Offline-Only)**: No secret keys are needed to boot or run. Note that Chrome's Web Speech API routes speech recognition through the browser/OS speech service (requiring internet), and Tesseract.js loads its WASM/language data on first run.
- **Browser Bedside Constraint**: Because this is a web app (not a native OS daemon), "zero-touch" bedside reminders require one initial tap by the caregiver to arm audio/mic and leaving the browser tab open (kept awake via the Screen Wake Lock API where supported).
- **WhatsApp / Email Escalation**: In Zero-Key Mode without a paid WhatsApp Business API backend, caregiver alerts generate pre-filled `wa.me` and `mailto:` escalation links.

---

## 4. Key Source Modules (`src/`)

- `src/App.tsx`: Clean mobile-phone-framed UI, 4-stage voice flow, real clock scheduler + Wake Lock, and zero-guess safety gating.
- `src/engines/ocrEngine.ts`: Persistent Tesseract.js v7 worker, 4-frame Laplacian sharpest burst capture, ROI crop, contrast stretch, and dark-foil auto-invert.
- `src/engines/drugIntelligence.ts`: Generic composition parser, 100+ generic salt vocabulary, WHO INN stem classifier, and optional key-less NIH RxNav spelling check.
- `src/engines/wrongPillVerifier.ts`: Salt/brand + circular HSV mismatch verifier with strict `< 0.70` tentative Yes/No fallback when print is unreadable.
- `src/engines/voiceEngine.ts`: Low-latency turn-taking speech engine with exponential backoff, TTS watchdog, iOS Safari adaptation, and 5-best alternative scoring.
- `src/engines/medicalVocabulary.ts` & `src/engines/voiceSetupParser.ts`: Phonetic medical term rescue, filler/self-repair cleanup, and spoken phone/Gmail parsing.
- `src/engines/scheduler.ts`: Clock-driven dose reminder scheduler (`parseClockTime` + `startMedicineScheduler`).
- `src/engines/nurseConversation.ts`: Trilingual (`en-IN`, `hi-IN`, `mr-IN`) Home Nurse dialogue engine.
