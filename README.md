# DrishtiDawa (दृष्टि-दवा)

**Zero-Touch Voice & 360° Vision Medication Companion for Elders and Caregivers**

[![Live App](https://img.shields.io/badge/Live_PWA-drishti--dawa--app.web.app-10b981?style=for-the-badge)](https://drishti-dawa-app.web.app)
[![Docker Ready](https://img.shields.io/badge/Docker-One_Command_Port_3000-2563eb?style=for-the-badge)](#quick-start-with-docker)
[![Zero Keys](https://img.shields.io/badge/API_Keys-Zero_Required-f59e0b?style=for-the-badge)](#privacy--zero-auth-architecture)

**Live Deployed PWA (iOS · Android · Desktop):** **https://drishti-dawa-app.web.app**

> **Test on Your Phone in 45 Seconds (No Indian Pill Strip Needed):**
> 1. Open **https://drishti-dawa-app.web.app** in **Safari (iPhone)** or **Chrome (Android)** *(if clicked inside LinkedIn/WhatsApp/Instagram, tap `⋯ → Open in Safari/Chrome` so live camera & mic work)*.
> 2. Tap **Test Camera Strip Scanner** to scan any real blister strip on your desk (`0°/90°/270°/180°` + `📸 HD`), **OR** tap **Try Instant Sample Strip Demo** to run the full 360° PP-OCRv4 + voice verification pipeline with no physical pill needed.
> 3. Confirm the pill, set `"1 week"` / `"2 PM"`, then open **Companion** and tap **Check Strip** or say *"I feel discomfort"* / *"मुझे अच्छा नहीं लग रहा"* to test wrong-pill prevention & urgent `ntfy.sh` + WhatsApp alerts.

DrishtiDawa enables families to enroll prescriptions once by voice and camera, and empowers elderly, post-stroke, or tremor patients to verify blister strips hands-free in **English (`en-IN`)**, **Hindi/Hinglish (`hi-IN`)**, and **Marathi (`mr-IN`)**.

---

## Quick Start with Docker

Run the complete production stack (React PWA + FastAPI + **PP-OCRv4 ONNX** + **Neural Indian TTS**) locally with **one command**, **zero API keys**, and **no `.env` file**:

```bash
git clone https://github.com/Aayush-pixel29/Techno-Voids-DrishtiDawa.git
cd Techno-Voids-DrishtiDawa
docker compose up --build
```

Once healthy, open **http://localhost:3000** in Chrome, Edge, or Safari.

| Endpoint | URL | Description |
|---|---|---|
| **Web & Mobile PWA** | `http://localhost:3000` | Production React app + Voice & Vision companion |
| **Health Check** | `http://localhost:3000/api/health` | Verifies `pp-ocrv4-onnx` and `edge-neural-indian` status |
| **360° Strip OCR** | `POST /api/scan` | Multi-angle (`0°/90°/270°/180°`) PP-OCRv4 with CLAHE glare flattening |
| **Neural Indian TTS** | `POST /api/tts` | Cached Microsoft Neural Indian voices (`Neerja`, `Swara`, `Aarohi`) |

### Local Development (Without Docker)

```bash
npm ci
npm run build   # Runs TypeScript check (tsc -b) + Vite production build
npm run dev     # Starts Vite dev server on localhost:5173
```

---

## Core Workflows

### 1. Caregiver Setup Workflow (`Setup / Scan`)
1. **Voice Onboarding (`EN / हिं / म`)**: Caregiver speaks naturally to set patient identity, health conditions, and filtered 10-digit WhatsApp/Gmail alert details (`voiceSetupParser.ts`).
2. **360° Strip Enrollment (Live Cam · HD Photo · Gallery Upload)**:
   - Hold any blister strip at any angle (`0°`, `90°`, `180°`, `270°`) in front of the webcam, tap **📸 HD Photo** on mobile to use the native 12MP macro autofocus camera, or tap **Upload** to choose an existing image.
   - **360° PP-OCRv4** extracts tiny composition print, active salts, and strength with green bounding-box visual confirmation—with **zero preloaded or hardcoded brand lists**.
3. **Schedule & Native OS Alarms**: Speak course duration and dose timings, then install offline lock-screen recurring reminders via **+ OS Alarms (`.ics`)** or live mobile push (`ntfy.sh`).

### 2. Elder Hands-Free Companion Workflow (`Companion`)
1. **Proactive Vernacular Reminders**: Plays an acoustic wake-up chime and speaks in the active Indian language (`en-IN`, `hi-IN`, or `mr-IN`) with automatic mic handoff after one-time audio unlock.
2. **Live Wrong-Pill & Strength-Conflict Guard**:
   - Elder holds up a strip or taps **Check Strip / 📸 HD / Upload**.
   - **PP-OCRv4 + Drug Intelligence** verifies exact brand + suffix (`Zerodol-MR` vs `Zerodol-SP`), canonical active salts, and dosage strength (**blocks wrong strengths** such as `10 mg` when `5 mg` is prescribed).
   - If foil print is unreadable or lighting is blurry (`<70%` clarity), DrishtiDawa **refuses to guess** and asks to retry.
3. **Safe Voice Logging & Family Alerts**:
   - **Negation & Question Guard**: Utterances like *"I did not take the pill"* or *"Which pill should I take?"* are never logged as `TAKEN`.
   - **Symptom False-Alarm Guard**: Harmless phrases like *"main theek hoon"* or *"I am not dizzy"* never trigger alerts, while genuine symptoms (*"my chest hurts"*, *"chakkar aa raha hai"*) dispatch immediate **`ntfy.sh` mobile push notifications** + **1-tap WhatsApp & Email** caregiver alerts.

---

## System Architecture

```mermaid
flowchart TD
    subgraph Client["Cross-Platform PWA (iOS Safari · Android Chrome · Desktop)"]
        UI["3-Tab Shell (Companion | Setup/Scan | Care Plan)\nLive Cam + Native 12MP HD Capture + Gallery Upload"]
        VE["Half-Duplex Voice Engine (en-IN / hi-IN / mr-IN)\nSynchronous iOS/Chrome TTS + 480ms Final-Grace Flush"]
        OCR["3-Tier 360° OCR Pipeline\nTier 1: /api/scan (FastAPI PP-OCRv4)\nTier 2: In-Browser PP-OCRv4 ONNX WASM (/models/)\nTier 3: Tesseract.js WASM Emergency Fallback"]
        NLU["Safety-Guarded Indic NLU & Verifier\nNegation/Question Lock • Strength Conflict Guard • 72-D Visual Check"]
        DB["Client-Side Care Database (IndexedDB + LocalStorage)"]
    end

    subgraph Server["Self-Contained FastAPI Container (Port 3000)"]
        PP["RapidOCR PP-OCRv4 ONNX (0°/90°/270°/180° + LAB CLAHE)\nBounded rec_batch_num=3 & Memory-Safe Threading"]
        TTS["Cached edge-tts Indian Neural Voices\nNeerja (en-IN) • Swara (hi-IN) • Aarohi (mr-IN)"]
    end

    subgraph Keyless["Zero-Key Public Services (Graceful Offline Degradation)"]
        FDA["OpenFDA & NIH RxNav Public APIs"]
        PUSH["ntfy.sh Mobile Push + Web Notifications + .ics OS Alarms"]
    end

    UI <--> VE
    VE <--> TTS
    UI <--> OCR
    OCR <--> PP
    OCR --> NLU
    NLU <--> FDA
    UI <--> DB
    NLU --> PUSH
```

### Module Breakdown

| Component | Path | Responsibility |
|---|---|---|
| **FastAPI Vision & TTS Server** | `backend/vision_server.py` | Serves React `dist/`, runs 360° PP-OCRv4 ONNX with LAB CLAHE glare flattening + bounding-box rendering (`/api/scan`), and streams LRU-cached Neural Indian TTS (`/api/tts`). |
| **3-Tier 360° OCR Client** | `src/engines/ocrEngine.ts` | Probes `/api/health`, runs Tier-1 FastAPI PP-OCRv4 or Tier-2 in-browser PP-OCRv4 ONNX WASM (`ppu-paddle-ocr/web` + `onnxruntime-web`), with Tier-3 Tesseract.js fallback. |
| **Drug Intelligence & Strength Guard** | `src/engines/drugIntelligence.ts` | Parses 100+ generic salts and 25 WHO INN stems, recovers crinkled-foil/thumb-occluded text, strips packaging stopwords, and detects strength mismatches (`strengthConflict`). |
| **Zero-Hallucination Strip Verifier** | `src/engines/wrongPillVerifier.ts` | Enforces brand+suffix matching, canonical salt overlap, token Jaccard confirmation, and strict refusal on unreadable labels (`UNKNOWN`). |
| **Voice & Echo-Locked Speech** | `src/engines/voiceEngine.ts` | Synchronous iOS/Chrome TTS priming, Chrome 15s stall keep-alive, `abort()` echo lock, and fast-final utterance flushing. |
| **Safety-Guarded Indic NLU** | `src/engines/phoneticMatcher.ts` | Handles English, Devanagari, and Hinglish/Marathi phonetics while blocking negated/question dose claims and non-symptom false alarms. |
| **Reminders, Alarms & Care DB** | `src/engines/scheduler.ts`, `calendarExport.ts`, `careDatabase.ts` | Persistent IndexedDB session storage, +10m snooze, 30-min escalation, `.ics` recurring calendar alarms, and `ntfy.sh` caregiver alerts. |

---

## Privacy & Zero-Auth Architecture

- **Zero Accounts & Zero Logins**: Family caregivers and elders start immediately with no registration wall or credentials needed.
- **Zero Secret Keys**: Ships with `.env.example` placeholder metadata only; boots cleanly with **no `.env` file** and **no paid AI/cloud keys**.
- **Local-First Patient Storage**: All caregiver profiles, medication schedules, and dose/symptom logs remain inside the user's browser (`IndexedDB` + `localStorage`).
- **Static & Docker Parity**: Both the Docker deployment (`http://localhost:3000`) and Firebase Hosting static PWA (`https://drishti-dawa-app.web.app`) execute **360° PP-OCRv4 ONNX** directly (FastAPI native or WebAssembly ONNX).

---

## Cross-Platform Usage Guide

| Platform | Best Scanning Method | Audio / Reminder Setup |
|---|---|---|
| **iPhone (iOS Safari / PWA)** | Tap **📸 HD** for native 12MP macro autofocus, or **Upload** from Photos | Tap Mic once to unlock iOS Web Audio + Speech; use **+ OS Alarms (`.ics`)** for locked-screen Apple Calendar alarms |
| **Android (Chrome / PWA)** | Use **Live Cam**, **📸 HD**, or **Upload** | Supports continuous Hindi/English/Marathi voice recognition, `ntfy.sh` push alerts, and `.ics` Google Calendar alarms |
| **Laptop (Chrome / Edge)** | Hold strip ~20 cm from webcam (`Live Cam`) or **Upload** any strip image | Hands-free continuous half-duplex voice + Neural Indian TTS (in Docker mode) or Web Speech synthesis |

---

## Verified Benchmark Results

Measured on real metallic blister strip photographs (`Zenix-ESO`, `Toothlac-DT`, `Zerodol-MR`) and multilingual voice safety test suites:

| Verification Suite | Measured Result | Notes |
|---|---|---|
| **360° Real-Strip OCR (`0° / 90° / 180° / 270°`)** | **`11 / 12` (`92%`) PASS** | Avg latency `3,690 ms` (`Zenix-ESO` `4/4`, `Zerodol-MR` `4/4`, `Toothlac-DT` `3/4`; 1 severe-glare angle safely refused instead of guessing) |
| **Cross-Strip Wrong-Pill Matrix** | **`9 / 9` (`100%`) PASS** | Correctly separates `Zenix-ESO`, `Toothlac-DT`, and `Zerodol-MR` across every pair |
| **Blurry / Blank Zero-Guess Refusal** | **PASS (`0` hallucinations)** | Returns empty brand & salts when no readable label is present |
| **Dosage Strength Conflict Guard** | **PASS** | Blocks holding `10 mg` when `5 mg` is prescribed (`Amlodipine`, etc.) |
| **Negated / Question Dose Guard** | **`0%` false dose logs** | *"I did not take the pill"*, *"Which pill should I take?"*, *"Maine goli nahi li"* never log `TAKEN` |
| **False-Alarm & Symptom Guard** | **`0%` false alerts · `100%` symptoms caught** | *"main theek hoon"* / *"I am not dizzy"* trigger `0` alerts; *"my chest hurts"* triggers urgent alert |
| **Neural Indian TTS (`/api/tts`)** | **`3 / 3` (`en-IN`, `hi-IN`, `mr-IN`) `200 OK`** | Streams verified `audio/mpeg` (`27 KB – 46 KB`) with instant offline browser fallback |
