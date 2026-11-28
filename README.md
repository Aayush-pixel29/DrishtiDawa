# DrishtiDawa (दृष्टि-दवा) — Zero-Touch Voice & Camera Medication Companion for India

**DrishtiDawa** is a voice-first, zero-touch bedside medication and symptom companion built for elderly post-stroke survivors, upper-limb amputees, Parkinson's tremor patients, and their working family caregivers across India.

- **Theme**: **Healthcare Access** (overlapping with **Everyday Access for All**)
- **100% Free, Zero-API-Key Execution**: Runs immediately out-of-the-box with `docker compose up` on port `3000` (`http://localhost:3000`) with **zero secret keys** and **no `.env` file required**.
- **Selectable-Text Pitch Deck PDF Included**: Open `http://localhost:3000/pitch-deck.html` inside the running app and click **"Save / Print as Selectable-Text PDF"** to export a 100% real-text PDF covering all 4 mandatory Round 2 rubric sections.

---

## 1. Friend & Judge 1-Command Verification (`docker compose up`)

Clone this public repository into any clean folder and run:

```bash
git clone https://github.com/Aayush-pixel29/DrishtiDawa.git
cd DrishtiDawa
docker compose up --build
```

Then open **http://localhost:3000** in Chrome or Edge.
- No login wall, no `.env` file required, and no external API keys needed.
- Optional environment variable template is provided in `.env.example` (`VITE_GEMINI_API_KEY=optional_gemini_key_here`). When unset, DrishtiDawa runs **100% locally** using the Browser Web Speech API (`hi-IN`, `mr-IN`, `en-IN`), Web Audio API Multi-Tone Acoustic Chimes, HTML5 Canvas HSV Spatial Color-Zone + Laplacian Blur/Luminance detection, and **Tesseract.js v7** WebAssembly OCR.

### Run Locally Without Docker (Node.js 18+)
```bash
npm install
npm run dev
```

---

## 2. Visual End-to-End Voice & Vision Clinical Architecture

```mermaid
flowchart TD
    A["1. Proactive 2:00 PM Wake-Up (WAKE_ALERT)"] -->|"Loud Another-Room Multi-Tone Chime + TTS in Hindi/Marathi/Hinglish"| B["Auto-Opens Microphone Without Screen Tap"]
    B --> C["2. Hands-Free Patient Speech (hi-IN / mr-IN / en-IN)"]
    C --> D{"Voice Confidence >= 0.70?"}
    D -->|"No (<70% Fan Noise / Slurred Speech)"| E["ZERO-GUESS SAFETY LOCK (CONFIRM_YES_NO)"]
    E -->|"Never guesses drug name • Speaks RETRY / Strict Yes-No Prompt"| F["Caregiver Warning Sent to WhatsApp & Email"]
    D -->|"Yes (>=70%)"| G["Prescription-Locked Levenshtein Phonetic Matcher"]
    G -->|"IDENTIFY_PILL: 'Table par konsi goli leni hai?'"| H["3. Tabletop Strip Vision (SCANNING_TABLE)"]
    H --> I["Canvas HSV Color-Zone (Left/Center/Right) + Blur/Luminance Guard + Tesseract.js v7 OCR"]
    I --> J["Draws Thick Green Box on Blue Strip (Left) & Speaks: 'Pick up the blue strip on the left side. Take 1 tablet of Amlodipine 5 mg with water.'"]
    G -->|"TAKEN_WITH_SYMPTOM: 'Goli le liya, par thoda chakkar aa raha hai'"| K["4. Dose + Side-Effect Logged (FAMILY_ALERT_SENT)"]
    K --> L["Marks 2:00 PM Amlodipine 5 mg TAKEN in Green + Logs 'Dizziness' + Dispatches Live WhatsApp & Fallback Email Alert to Son"]
```

---

## 3. The Winning 3-Step Voice Core Flow (Try It Live at `http://localhost:3000`)

1. **Step 1 — Proactive Wake-Up (`WAKE_ALERT`)**:
   - Click **"Step 1: Trigger 2:00 PM Wake-Up Alarm"** in the bottom toolbar.
   - A high-decibel multi-tone chime rings (audible even if the elder is in another room), the banner flashes bright yellow (`TIME FOR MEDICINE — 2:00 PM`), and the app speaks aloud:
     > *"Namaste Baba, it is 2 PM. Your lunch is done, so it is time for your blood pressure tablet. Just ask me which strip on the table you should take."*
   - Immediately after speaking, the microphone switches to active listening without any screen touch.

2. **Step 2 — Hands-Free Foil Strip Identification (`SCANNING_TABLE` → `CONFIRM_YES_NO`)**:
   - Speak aloud in Hindi, Marathi, or Hinglish: ***"Table par konsi goli leni hai?"*** (or click **"Step 2"** in the toolbar).
   - The vision engine checks frame brightness & sharpness, scans the 3 foil strips on the table (`Amlodipine 5 mg` Blue Strip on the Left, `Metformin 500 mg` White Strip in the Center, `EcoSprin 75 mg` Red Strip on the Right), draws a thick green bounding box around the Blue Strip, and speaks aloud:
     > *"Pick up the blue strip on the left side. Take one tablet of Amlodipine 5 mg with water."*

3. **Step 3 — Combined Dose Confirmation & Urgent Dizziness Alert (`FAMILY_ALERT_SENT`)**:
   - Speak aloud: ***"Goli le liya, par thoda chakkar aa raha hai"*** (or click **"Step 3"** in the toolbar).
   - DrishtiDawa updates the 2:00 PM dose badge to **TAKEN** in green, logs **"Dizziness (Chakkar)"** under patient symptoms, speaks a comforting instruction to sit back and rest, and immediately pops up the live Caregiver WhatsApp & Email escalation card:
     > *"2:04 PM Alert: Baba took Amlodipine 5 mg, but reported feeling dizzy"* (with 1-click **Send Real WhatsApp (`wa.me`)** and **Escalate via Email (`mailto:`)** buttons).

4. **Zero-Guess Safety Rule (`< 0.70` Confidence Lock)**:
   - Click **"Noisy Room (<70% Conf)"** or **"Slurred Speech Lock"** in the bottom toolbar and speak.
   - When speech or camera confidence drops below `0.70`, DrishtiDawa **never guesses a medicine name**—it flashes a `RETRY` / `STRICT YES-NO LOCK` banner, asks for an explicit Yes/No confirmation aloud, and logs a safety alert for the caregiver.

---

## 4. Codebase Architecture (`src/`)

- `src/data/prescriptions.ts`: Preloaded Indian prescription JSON (`Metformin 500 mg` White Strip 9:00 AM, `Amlodipine 5 mg` Blue Strip 2:00 PM, `EcoSprin 75 mg` Red Strip 9:00 PM) with Hindi/Marathi/Hinglish spoken aliases.
- `src/engines/voiceEngine.ts`: Web Speech API (`SpeechRecognition` + `speechSynthesis` TTS) + Web Audio API high-decibel Another-Room multi-tone chime + Noisy Room & Slurred Speech confidence simulators.
- `src/engines/phoneticMatcher.ts`: Custom Levenshtein fuzzy matcher & compound Hinglish/Marathi intent parser (`IDENTIFY_PILL`, `CONFIRM_TAKEN`, `TAKEN_WITH_SYMPTOM`, `REPORT_SYMPTOM`, `YES`, `NO`, `REPEAT_LOUDER`) strictly locked to the active prescription list.
- `src/engines/visionScanner.ts`: Live webcam capture + built-in sample tabletop canvas renderer + Laplacian sharpness/brightness quality guard + HSV spatial color-zone detector + Tesseract.js v7 WebAssembly OCR.
- `src/engines/stateMachine.ts`: Strict 5-state clinical workflow (`IDLE` → `WAKE_ALERT` → `SCANNING_TABLE` → `CONFIRM_YES_NO` → `FAMILY_ALERT_SENT`), Zero-Guess Safety Rule (`< 0.70`), and real WhatsApp (`wa.me`) / Email (`mailto:`) link builders.
- `src/components/CaregiverGuideModal.tsx`: Step-by-step bedside tabletop placement guide and caregiver contact setup wizard for working sons/daughters.
- `public/pitch-deck.html`: 6-slide selectable-text Pitch Deck HTML-to-PDF generator covering Problem/Solution, Target Users (15–20M patients + 20M caregivers), Dependencies & Zero-Key Fallback, and 90-Day Pilot Launch Plan.
