import React from 'react';
import { Mic, Camera, Sparkles, Trash2, CheckCircle2, Eye, Volume2 } from 'lucide-react';
import { StoredCareSession } from '../engines/careDatabase';

interface AnimatedWelcomeProps {
  hasSavedProfile: boolean;
  savedPatientRelation: string;
  savedCaregiverName: string;
  savedMedCount: number;
  savedSessions: StoredCareSession[];
  onStartFreshSetup: () => void;
  onOpenExistingCompanion: () => void;
  onLoadSession: (session: StoredCareSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onTestVisionFirst?: () => void;
  onTrySampleDemo?: () => void;
}

/**
 * Clean, plain, well-arranged starting screen:
 *  1. Clear header & simple 3-step summary (Eyes + Ears + Nurse).
 *  2. Direct "Test Camera Strip Scanner" & 1-tap "Try Sample Strip Demo (No Pill Needed)" buttons.
 *  3. "Start Voice-Guided Family Setup" button.
 *  4. Saved Care Database list (if any setups exist).
 */
export const AnimatedWelcome: React.FC<AnimatedWelcomeProps> = ({
  hasSavedProfile,
  savedPatientRelation,
  savedCaregiverName,
  savedMedCount,
  savedSessions,
  onStartFreshSetup,
  onOpenExistingCompanion,
  onLoadSession,
  onDeleteSession,
  onTestVisionFirst,
  onTrySampleDemo,
}) => {
  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-4">
      {/* 1. Plain, Clean Header Card */}
      <div className="bg-slate-950 border border-slate-800 rounded-3xl p-5 space-y-3 text-left shadow-lg">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 text-xs font-bold">
          <Eye className="w-3.5 h-3.5" />
          <span>Voice & Vision Medicine Companion</span>
        </div>

        <h2 className="text-2xl font-black tracking-tight text-white">
          Welcome to <span className="text-amber-400">DrishtiDawa</span>
        </h2>

        <p className="text-xs text-slate-300 leading-relaxed">
          Hold any medicine strip upright, sideways, or upside down—our camera reads small print (360°) while listening to your voice in Hindi, English, or Marathi.
        </p>

        {/* Clean 3-Step Visual Arrangement */}
        <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5 space-y-1">
            <Camera className="w-4 h-4 text-emerald-400" />
            <div className="font-black text-white">Eyes</div>
            <div className="text-[11px] text-slate-300 leading-tight">
              Reads rotated &amp; tiny strip print
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5 space-y-1">
            <Mic className="w-4 h-4 text-amber-400" />
            <div className="font-black text-white">Ears</div>
            <div className="text-[11px] text-slate-300 leading-tight">
              Listens patiently in 3 languages
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5 space-y-1">
            <Volume2 className="w-4 h-4 text-sky-400" />
            <div className="font-black text-white">Nurse</div>
            <div className="text-[11px] text-slate-300 leading-tight">
              Verifies pill &amp; alerts family
            </div>
          </div>
        </div>
      </div>

      {/* 2. Primary Well-Arranged Actions */}
      <div className="space-y-2.5">
        {/* Option A: Test Camera Strip Vision Immediately (No Setup Questions Needed First!) */}
        {onTestVisionFirst && (
          <button
            type="button"
            onClick={onTestVisionFirst}
            className="w-full py-3.5 px-4 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-sm flex items-center justify-between shadow-lg transition-all"
          >
            <span className="flex items-center gap-2.5">
              <Camera className="w-5 h-5 stroke-[2.5]" />
              <span>Test Camera Strip Scanner</span>
            </span>
            <span className="text-xs font-extrabold opacity-80">Scan Live →</span>
          </button>
        )}

        {/* Option A2: Instant Zero-Strip Sample Demo for Phone Reviewers */}
        {onTrySampleDemo && (
          <button
            type="button"
            onClick={onTrySampleDemo}
            className="w-full py-3 px-4 rounded-2xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/40 text-sky-200 font-black text-xs flex items-center justify-between transition-all"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
              <span>Try Instant Sample Strip Demo (No Pill Needed)</span>
            </span>
            <span className="text-[11px] font-extrabold text-sky-300 shrink-0">30s Demo →</span>
          </button>
        )}

        {/* Option B: Full Voice-Guided Setup */}
        <button
          type="button"
          onClick={onStartFreshSetup}
          className="w-full py-3.5 px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm flex items-center justify-between shadow-lg transition-all"
        >
          <span className="flex items-center gap-2.5">
            <Mic className="w-5 h-5 stroke-[2.5]" />
            <span>Start Voice-Guided Family Setup</span>
          </span>
          <span className="text-xs font-extrabold opacity-80">Speak →</span>
        </button>

        {/* Option C: Open Existing Companion */}
        {hasSavedProfile && (
          <button
            type="button"
            onClick={onOpenExistingCompanion}
            className="w-full py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-amber-300 flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 truncate">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Continue {savedPatientRelation}’s Companion ({savedMedCount} med{savedMedCount === 1 ? '' : 's'})
              </span>
            </span>
            <span className="text-[10px] text-slate-400 shrink-0">by {savedCaregiverName} →</span>
          </button>
        )}
      </div>

      {/* 3. Saved Care Database Sessions */}
      {savedSessions.length > 0 && (
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3 text-left space-y-1.5 max-h-[125px] overflow-y-auto">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Saved Care Database ({savedSessions.length})
          </div>
          {savedSessions.map((sess) => (
            <div
              key={sess.id}
              className="flex items-center justify-between gap-2 py-1 border-t border-slate-800/80 text-xs"
            >
              <button
                type="button"
                onClick={() => onLoadSession(sess)}
                className="flex-1 min-w-0 text-left truncate hover:text-amber-300 font-bold text-white flex items-center gap-1.5 py-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {sess.profile.patientRelation} ({sess.profile.patientCondition || 'General Care'}) •{' '}
                  {sess.prescriptions.length} pill{sess.prescriptions.length === 1 ? '' : 's'}
                  {sess.profile.caregiverName ? ` • ${sess.profile.caregiverName}` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteSession(sess.id)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-red-300 hover:bg-slate-900 shrink-0"
                title="Delete saved setup"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
