# DrishtiDawa (दृष्टि-दवा) — Voice-First & Vision Elder Medication Companion

**DrishtiDawa** is a mobile-first, zero-key voice-and-vision medication companion built for elderly post-stroke survivors, hand-disabled patients, and their working family caregivers across India.

- **Theme**: **Healthcare Access** (overlapping with **Everyday Access for All**)
- **Zero-Key & Zero-Preloaded-Data**: Boots directly via `docker compose up --build` on port `3000` (`http://localhost:3000`) with **zero API keys**, **no `.env` file**, and **zero preloaded/hardcoded medicine lists** — enroll and verify *any* real medicine strip live!
- **Live HTTPS App (Firebase Hosting)**: **https://drishti-dawa-app.web.app**
- **Selectable-Text Pitch Deck PDF**: **http://localhost:3000/pitch-deck.html** (and **https://drishti-dawa-app.web.app/pitch-deck.html**)

---

## 1. One-Command Verification (`docker compose up`)

```bash
git clone https://github.com/Aayush-pixel29/DrishtiDawa.git
cd DrishtiDawa
docker compose up --build
```

Open **http://localhost:3000** in Chrome, Edge, or Safari (mobile PWA supported!).
- **Single self-contained container** on port `3000` serving BOTH the React PWA (`dist/`) AND the local Python FastAPI **PP-OCRv4 ONNX + Neural Indian TTS** backend (`/api/scan`, `/api/tts`, `/api/health`).
- **No login wall** and **no `.env` file required**.
- **No webcam required**: Every scan screen includes a 1-tap **Upload Strip Photo** button so evaluators can test any blister-strip photo directly.

---

## 2. High-Level Design (HLD) & Low-Level Design (LLD)

### High-Level Architecture (HLD)

```mermaid
flowchart TD
    subgraph Client["Mobile PWA / Browser (iOS Safari, Android Chrome, Desktop)"]
        UI["3-Tab Mobile Shell (Companion | Setup/Scan | Care Plan)\n+ EN / HI / MR Switcher + Offline Service Worker (sw.js)"]
        VE["Multilingual Voice Engine (en-IN / hi-IN / mr-IN)\n+ Indic Normalizer (Devanagari/Hinglish) + Half-Duplex Echo Lock"]
        OCR["Hybrid OCR Client\n(Primary: Local /api/scan PP-OCRv4 • Fallback: Browser Tesseract.js WASM)"]
        DI["Zero-Preloaded Drug Intelligence\n(100+ Generic Salts + 25 WHO INN Stems + Scored Brand Selection)"]
        VER["Zero-Hallucination Strip Verifier\n(Brand+Suffix Match + Canonical Salts + Token Jaccard + 72-D Fingerprint)"]
        SCHED["Persistent Wall-Clock Scheduler\n(+10m Snooze • 30m Missed-Dose Escalation • .ics OS Calendar Alarms)"]
        DB["Multi-Session Care Database (IndexedDB + LocalStorage)"]
    end

    subgraph Backend["Local Zero-Key FastAPI Container (Port 3000)"]
        PP["PP-OCRv4 ONNX (RapidOCR: DBNet++ + Angle Cls + SVTR-LCNet)\n+ LAB CLAHE Glare Flattening + 0°/90°/270° Auto-Orientation"]
        TTS["Zero-Key Neural Indian TTS (/api/tts via edge-tts)\nNeerja (en-IN) • Swara (hi-IN/Hinglish) • Aarohi (mr-IN) + LRU Cache"]
    end

    subgraph External["Zero-Key Public Endpoints (Graceful Offline Fallback)"]
        FDA["OpenFDA & NIH RxNav Public Drug Label APIs"]
        NTFY["OS Notifications + ntfy.sh Live Mobile Push + WhatsApp / Gmail Links"]
    end

    UI <--> VE
    VE <--> TTS
    UI <--> OCR
    OCR <--> PP
    OCR --> DI --> VER
    DI <--> FDA
    UI <--> DB
    SCHED --> UI --> NTFY
```

### Low-Level Module Design (LLD)

| Module | File | Responsibility |
|---|---|---|
| **PP-OCRv4 & Neural TTS Server** | `backend/vision_server.py` | Runs local CPU ONNX PP-OCRv4 (`0° + 90° + 270°` + LAB CLAHE glare flattening + green/cyan bounding-box previews), streams cached Neural Indian TTS (`/api/tts`), and serves the production React PWA (`dist/`). |
| **3-Tab Mobile PWA Controller** | `src/App.tsx`, `public/sw.js`, `public/manifest.json` | Manages `Companion` (Elder view with multi-medicine switcher, Check Strip, Snooze +10m, Replay), `Setup / Scan` (camera hides automatically during talking steps), and `Care Plan` (`.ics` OS alarm export, live alerts). |
| **Hybrid OCR Client** | `src/engines/ocrEngine.ts` | Routes live camera frames & downscaled mobile uploads (`<=1280px`) to `/api/scan` with instant peek-abort on Scan Now; automatically falls back to browser Tesseract.js WASM on static hosting. |
| **Generic Drug Intelligence** | `src/engines/drugIntelligence.ts` | Pre-splits attached dosages (`Aceclofenac100mg&Tizanidine2mg`), rescues counter-ion salts (`Ketorolac Tromethamine`), scores brand candidates without any hardcoded brand DB, and enriches via keyless OpenFDA/RxNav. |
| **Zero-Hallucination Verifier** | `src/engines/wrongPillVerifier.ts`, `src/engines/visualFingerprint.ts` | Checks strict brand+suffix match (`Zerodol-MR` vs `Zerodol-SP`), canonical salts, and PP-OCRv4 token Jaccard overlap; refuses to hallucinate "Wrong Medicine" when text is unreadable (`UNKNOWN`). |
| **Indic Voice & NLU** | `src/engines/voiceEngine.ts`, `src/engines/indicNormalizer.ts`, `src/engines/phoneticMatcher.ts`, `src/engines/voiceSetupParser.ts` | Trilingual (`en-IN`, `hi-IN`, `mr-IN`) half-duplex turn-taking, Devanagari→Roman phonetic transliteration, word-boundary intent matching, and filtered Indian phone/Gmail parsing. |
| **Offline Clock & OS Alarms** | `src/engines/scheduler.ts`, `src/engines/calendarExport.ts`, `src/engines/careDatabase.ts` | Persistent wall-clock reminders with `visibilitychange` catch-up, +10m Snooze, 30-min missed-dose caregiver escalation, ServiceWorker OS notifications, `ntfy.sh` push, and 1-tap `.ics` recurring iOS/Android Calendar alarms. |

---

## 3. Honest Technical & Operational Notes

- **Zero API Keys Required**: No secret keys or `.env` files are needed to build or run. PP-OCRv4 runs 100% locally inside the Docker container on CPU. Neural Indian TTS (`/api/tts`), OpenFDA, RxNav, and `ntfy.sh` require internet and degrade gracefully to local browser speech/offline mode when offline.
- **iOS & Android Lock-Screen Alarms**: Because mobile browsers suspend background JS when the screen is locked, DrishtiDawa provides a 1-tap **`+ OS Alarms (.ics)`** button in Care Plan that installs recurring native Calendar alarms (`RRULE` + `VALARM`) working **100% offline even when the phone is locked**.
