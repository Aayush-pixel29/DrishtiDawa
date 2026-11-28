import React from 'react';
import {
  X,
  CheckCircle2,
  Camera,
  Volume2,
  ShieldCheck,
  Smartphone,
  MessageSquare,
  Mail,
  Sun,
  Layers,
} from 'lucide-react';

interface CaregiverGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  caregiverPhone: string;
  setCaregiverPhone: (v: string) => void;
  caregiverEmail: string;
  setCaregiverEmail: (v: string) => void;
}

export const CaregiverGuideModal: React.FC<CaregiverGuideModalProps> = ({
  isOpen,
  onClose,
  caregiverPhone,
  setCaregiverPhone,
  caregiverEmail,
  setCaregiverEmail,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Caregiver Step-by-Step Tabletop Setup & Visual Architecture Guide"
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-slate-900 border-2 border-amber-400 rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <span className="px-2.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black text-xs uppercase">
              Working Son / Daughter 1-Time Bedside Setup Wizard
            </span>
            <h2 className="text-2xl font-black text-white mt-1">
              How to Set Up DrishtiDawa for Your Elderly Parents (Zero-Touch Operation)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Set up once before leaving for work. Your parent operates the app 100% by voice without touching the screen.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 4-Step Visual Placement & Setup Guide for Working Son/Daughter */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-amber-400 font-black text-sm">
              <Layers className="w-5 h-5" />
              <span>Step 1: Arrange Foil Strips in 3 Tray Zones</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Place the 3 prescribed foil blister strips flat on the bedside table with 3–4 cm separation so the camera clearly sees each zone:
            </p>
            <ul className="text-xs space-y-1 text-slate-200 font-semibold">
              <li>• <strong className="text-blue-400">LEFT Zone:</strong> Blue Strip — Amlodipine 5 mg (2:00 PM BP)</li>
              <li>• <strong className="text-white">CENTER Zone:</strong> White Strip — Metformin 500 mg (9:00 AM Sugar)</li>
              <li>• <strong className="text-red-400">RIGHT Zone:</strong> Red Strip — EcoSprin 75 mg (9:00 PM Heart)</li>
            </ul>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 font-black text-sm">
              <Camera className="w-5 h-5" />
              <span>Step 2: Angle Bedside Phone & Check Lighting</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Rest the phone on a stand ~25–35 cm above the table pointing down at the strips. Our real-time <strong>Laplacian Blur & Luminance Detector</strong> checks frame quality:
            </p>
            <ul className="text-xs space-y-1 text-slate-200 font-semibold">
              <li>• <Sun className="w-3.5 h-3.5 inline text-amber-400" /> Keep normal room tube-light on to avoid foil glare.</li>
              <li>• <ShieldCheck className="w-3.5 h-3.5 inline text-emerald-400" /> If blurred or dim (&lt;70% confidence), the app refuses to guess and locks into strict YES/NO confirmation.</li>
            </ul>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-sky-400 font-black text-sm">
              <Volume2 className="w-5 h-5" />
              <span>Step 3: Another-Room Loud Chime & Auto-Mic</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              If Baba/Aaji is in another room or has mild hearing loss at 2:00 PM, DrishtiDawa plays a <strong>High-Decibel Multi-Tone Acoustic Chime</strong> before speaking slowly (0.87x Elder Cadence) and automatically opens the microphone without any screen tap.
            </p>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-purple-400 font-black text-sm">
              <Smartphone className="w-5 h-5" />
              <span>Step 4: Install to Home Screen (PWA)</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              No Play Store download or login required. On Chrome Android/Desktop, tap <strong>"Add to Home Screen / Install DrishtiDawa"</strong> to run full-screen on the bedside phone. All preferences persist locally.
            </p>
          </div>
        </div>

        {/* Live Caregiver WhatsApp & Email Escalation Contacts */}
        <div className="bg-slate-950 border border-emerald-700/60 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-black uppercase text-emerald-400 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4" />
              <span>Real-Time Caregiver WhatsApp & Unread-Email Escalation Contacts</span>
            </div>
            <span className="text-[11px] text-slate-400">Saved automatically to browser localStorage</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Working Child WhatsApp Number (with country code):
              </label>
              <input
                type="text"
                value={caregiverPhone}
                onChange={(e) => setCaregiverPhone(e.target.value)}
                placeholder="919876543210"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Fallback Escalation Email (if WhatsApp unread):
              </label>
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-400 shrink-0" />
                <input
                  type="email"
                  value={caregiverEmail}
                  onChange={(e) => setCaregiverEmail(e.target.value)}
                  placeholder="rohan.caregiver@family.in"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Visual End-to-End Voice + Vision Workflow Diagram */}
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="text-xs font-black uppercase text-amber-300">
            Visual End-to-End Voice & Vision Clinical Workflow
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
              <div className="font-black text-amber-400">1. 2:00 PM WAKE_ALERT</div>
              <p className="text-[11px] text-slate-300 mt-1">
                Loud Another-Room Chime + TTS speaks in Hindi/Marathi/Hinglish & auto-opens Mic.
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
              <div className="font-black text-sky-400">2. VOICE INTENT</div>
              <p className="text-[11px] text-slate-300 mt-1">
                Patient asks: <em>"Table par konsi goli leni hai?"</em> (Levenshtein fuzzy match).
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
              <div className="font-black text-emerald-400">3. SCANNING_TABLE</div>
              <p className="text-[11px] text-slate-300 mt-1">
                HSV Color-Zone + Blur/Light Check + Tesseract.js v7 OCR highlights Blue Strip on Left.
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
              <div className="font-black text-red-400">4. &lt;70% SAFETY LOCK</div>
              <p className="text-[11px] text-slate-300 mt-1">
                If noisy fan or blurry strip (&lt;0.70 conf), refuses to guess & locks to YES/NO retry.
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
              <div className="font-black text-purple-400">5. FAMILY_ALERT_SENT</div>
              <p className="text-[11px] text-slate-300 mt-1">
                <em>"Goli le liya, par chakkar aa raha hai"</em> → Logs TAKEN + Urgent WhatsApp & Email.
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Save Caregiver Setup & Return to Bedside Companion</span>
          </button>
        </div>
      </div>
    </div>
  );
};
