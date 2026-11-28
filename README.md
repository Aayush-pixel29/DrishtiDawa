# DrishtiDawa (दृष्टि-दवा) — Voice-First & Vision Elder Medication Companion

**DrishtiDawa** is a mobile-first, voice-and-vision medication and symptom companion built for elderly post-stroke survivors, hand-disabled patients, and their working family caregivers across India.

- **Theme**: **Healthcare Access** (overlapping with **Everyday Access for All**)
- **Zero-Key Startup**: Boots directly via `docker compose up --build` on port `3000` (`http://localhost:3000`) with **zero secret keys** and **no `.env` file required**.
- **Live HTTPS App (Firebase Hosting)**: **https://drishti-dawa-app.web.app**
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
- **No webcam required to evaluate**: When no camera is connected, DrishtiDawa displays a built-in simulated tabletop strip frame so evaluators can still test scanning and verification.

---

## 2. High-Level Design (HLD) & Low-Level Design (LLD)

### High-Level Architecture (HLD)

```mermaid
flowchart TD
    subgraph Client["Browser / Mobile PWA (Zero Secret Keys)"]
        UI["3-Tab Mobile Shell (Companion | Setup/Scan | Care Plan)\n+ 3D Monochrome Topological Welcome"]
        VE["Voice Engine (Web Speech ASR + TTS + 380ms Echo Guard\n+ 5-Best Medical Vocabulary Scoring)"]
        OCR["3-Pass Foil OCR Engine (Tesseract.js v7 Warm Worker\n+ Clean Grayscale + Glare-Clamped Local Contrast + Inverted Pass)"]
        FP["72-D Visual Fingerprint Engine\n(24-Bin Hue Histogram + 4x4 Spatial Layout Grid)"]
        DI["Generic Drug Intelligence\n(100+ Generic Salts + 25 WHO INN Stems + Keyless OpenFDA / RxNav)"]
        DB["Persistent Care Database\n(IndexedDB + LocalStorage Multi-Session Store)"]
        SCHED["Clock Scheduler + Screen Wake Lock"]
    end

    subgraph External["Zero-Key Public Endpoints (Graceful Offline Fallback)"]
        FDA["OpenFDA & NIH RxNav Public Drug Label APIs"]
        NTFY["ntfy.sh Real-Time Mobile Push Channel + WhatsApp / Email Links"]
    end

    UI <--> VE
    UI <--> OCR
    UI <--> FP
    OCR --> DI
    DI <--> FDA
    UI <--> DB
    SCHED --> UI
    UI --> NTFY
```

### Low-Level Module Design (LLD)

| Module | File | Responsibility |
|---|---|---|
| **3D Monochrome Welcome** | `src/components/AnimatedWelcome.tsx` | 60 FPS 3D topological point-cloud & wireframe canvas of a young caregiver supporting an elder, plus multi-session Care Database loader. |
| **3-Tab Mobile Controller** | `src/App.tsx` | Manages `Companion` (Elder view), `Setup / Scan` (Voice + Camera onboarding with Confirm/Retry, Elder Nickname, and Course Duration), and `Care Plan` tabs. |
| **Multi-Pass Foil OCR** | `src/engines/ocrEngine.ts` | Persistent Tesseract.js v7 worker, 5-frame sharpest burst, continuous non-interrupting `peekLiveStripText()`, and 3 preprocessing passes (Clean Grayscale, Integral-Image Specular Clamping, Inverted Foil). |
| **Generic Drug Intelligence** | `src/engines/drugIntelligence.ts` | Extracts printed composition salts, classifies unknown generics via WHO INN stems (`-sartan`, `-statin`, `-prazole`, `-fenac`, etc.), and queries keyless OpenFDA/RxNav. |
| **72-D Visual Fingerprint** | `src/engines/visualFingerprint.ts` | Computes 24-bin Hue histogram + 4×4 spatial RGB grid (`< 3 ms`) and cosine similarity for visual strip verification. |
| **Wrong-Pill Verifier** | `src/engines/wrongPillVerifier.ts` | Combines OCR salt/brand matching + 72-D Visual Fingerprint similarity + `< 0.70` Zero-Guess Safety Rule (colour-only matches cap at `<= 0.65` and require explicit Yes/No). |
| **Voice & Phonetic Rescue** | `src/engines/voiceEngine.ts`, `src/engines/medicalVocabulary.ts`, `src/engines/voiceSetupParser.ts` | Trilingual (`en-IN`, `hi-IN`, `mr-IN`) turn-taking, 380 ms post-TTS echo guard, negation-aware condition filtering, and phonetic Gmail/phone reconstruction. |
| **Care Database & Live Push** | `src/engines/careDatabase.ts`, `src/components/CarePlanTab.tsx` | IndexedDB + LocalStorage session persistence, course duration tracking (`3d / 7d / 10d / 30d`, `+5d / +10d` extension, delete), and real-time `ntfy.sh` mobile push notifications. |
| **Clock Scheduler** | `src/engines/scheduler.ts` | Polls scheduled dose times (`parseClockTime` + `startMedicineScheduler`) with Screen Wake Lock. |

---

## 3. Honest Technical & Operational Notes

- **Zero API Keys Required**: No secret keys are needed to build or run. Chrome's Web Speech API routes audio through the browser/OS speech service (requiring internet), Tesseract.js loads its WASM/language data on first run, and OpenFDA / RxNav / `ntfy.sh` degrade gracefully when offline.
- **Browser Bedside Constraint**: Because this is a web app, bedside reminders require one initial tap to arm audio/mic permissions and leaving the browser tab open (kept awake via the Screen Wake Lock API).
