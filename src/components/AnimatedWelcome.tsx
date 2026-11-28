import React, { useEffect, useState } from 'react';
import { Mic, Sparkles, Heart, ShieldCheck } from 'lucide-react';

interface AnimatedWelcomeProps {
  hasSavedProfile: boolean;
  savedPatientRelation: string;
  savedCaregiverName: string;
  savedMedCount: number;
  onStartFreshSetup: () => void;
  onOpenExistingCompanion: () => void;
}

const WELCOME_LINES = [
  'Welcome to DrishtiDawa',
  'Your caring Home Nurse on mobile',
  'Speak naturally • Camera verifies every pill',
];

export const AnimatedWelcome: React.FC<AnimatedWelcomeProps> = ({
  hasSavedProfile,
  savedPatientRelation,
  savedCaregiverName,
  savedMedCount,
  onStartFreshSetup,
  onOpenExistingCompanion,
}) => {
  const [typedHeading, setTypedHeading] = useState('');
  const [lineIdx, setLineIdx] = useState(0);

  // Smooth typewriter greeting animation
  useEffect(() => {
    const target = WELCOME_LINES[0];
    let i = 0;
    const t = setInterval(() => {
      i++;
      setTypedHeading(target.slice(0, i));
      if (i >= target.length) clearInterval(t);
    }, 45);

    const subTimer = setInterval(() => {
      setLineIdx((prev) => (prev === 1 ? 2 : 1));
    }, 3200);

    return () => {
      clearInterval(t);
      clearInterval(subTimer);
    };
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-between text-center py-4 gap-5">
      {/* Animated Family Care Illustration (Child/Grandchild caring for Elder) */}
      <div className="relative w-full max-w-[280px] h-40 flex items-center justify-center">
        {/* Soft pulsing care halo */}
        <div className="absolute w-36 h-36 rounded-full bg-amber-400/10 animate-ping" style={{ animationDuration: '3.2s' }} />
        <div className="absolute w-28 h-28 rounded-full bg-emerald-400/10 animate-pulse" />

        <svg
          viewBox="0 0 260 140"
          className="w-full h-full relative z-10 drop-shadow-lg"
          aria-label="Family caring for elderly parent or grandparent"
        >
          {/* Warm home arch */}
          <path
            d="M35 122 C35 55, 225 55, 225 122"
            fill="none"
            stroke="#fbbf24"
            strokeOpacity="0.25"
            strokeWidth="2.5"
            strokeDasharray="5 5"
          />

          {/* Elder (Grandparent) on Left */}
          <g className="animate-pulse" style={{ animationDuration: '3.5s' }}>
            <circle cx="88" cy="56" r="18" fill="#fde68a" />
            {/* Silver hair bun / glasses */}
            <circle cx="72" cy="46" r="7" fill="#e2e8f0" />
            <circle cx="83" cy="56" r="4.5" fill="none" stroke="#1e293b" strokeWidth="1.5" />
            <circle cx="94" cy="56" r="4.5" fill="none" stroke="#1e293b" strokeWidth="1.5" />
            <path d="M68 118 C68 84, 108 84, 108 118" fill="#0ea5e9" />
          </g>

          {/* Caring Heart & Voice Waves in Center */}
          <g>
            <circle cx="130" cy="44" r="13" fill="#f43f5e" fillOpacity="0.18" />
            <path
              d="M130 51 C124 46, 120 42, 120 38 C120 35, 122.5 33, 125 33 C127 33, 129 34.5, 130 36 C131 34.5, 133 33, 135 33 C137.5 33, 140 35, 140 38 C140 42, 136 46, 130 51 Z"
              fill="#fb7185"
            />
            {/* Gentle voice wave arcs */}
            <path d="M116 74 Q130 66 144 74" fill="none" stroke="#34d399" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M121 82 Q130 76 139 82" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />
          </g>

          {/* Son / Daughter / Grandchild on Right holding phone */}
          <g>
            <circle cx="172" cy="54" r="17" fill="#fed7aa" />
            <path d="M156 50 C158 34, 186 34, 188 50" fill="#1e293b" />
            <path d="M152 118 C152 82, 192 82, 192 118" fill="#10b981" />
            {/* Small glowing phone in hand */}
            <rect x="142" y="84" width="12" height="20" rx="3" fill="#0f172a" stroke="#fbbf24" strokeWidth="1.5" />
          </g>
        </svg>
      </div>

      {/* Animated Typewriter Title & Subtitle */}
      <div className="space-y-2 px-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-bold text-amber-300">
          <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
          <span>Caring for India’s Elders by Voice & Vision</span>
        </div>

        <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white min-h-[36px]">
          {typedHeading}
          <span className="inline-block w-0.5 h-6 bg-amber-400 ml-0.5 animate-pulse align-middle" />
        </h2>

        <p className="text-xs sm:text-sm text-slate-300 max-w-[310px] mx-auto leading-relaxed transition-opacity duration-500">
          {WELCOME_LINES[lineIdx || 1]} — set up once for your parent or grandparent in Hindi, English, or Marathi.
        </p>
      </div>

      {/* Primary Action Orb: Start Fresh Setup */}
      <div className="flex flex-col items-center gap-3 w-full">
        <button
          type="button"
          onClick={onStartFreshSetup}
          className="relative group w-36 h-36 rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 flex flex-col items-center justify-center shadow-[0_0_45px_rgba(251,191,36,0.35)] hover:scale-105 active:scale-95 transition-all"
        >
          <span className="absolute inset-0 rounded-full border-4 border-amber-300/60 animate-ping opacity-25" />
          <Mic className="w-10 h-10 stroke-[2.5] mb-1" />
          <span className="font-black text-sm tracking-tight">Start Fresh</span>
          <span className="text-[10px] font-bold opacity-80">New Voice Setup</span>
        </button>

        {/* Continue Existing Setup Option (clearly separated so old data never surprises the user!) */}
        {hasSavedProfile && (
          <button
            type="button"
            onClick={onOpenExistingCompanion}
            className="w-full py-3 px-4 rounded-2xl bg-slate-800/90 hover:bg-slate-700 border border-emerald-500/40 text-xs font-bold text-emerald-300 flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 truncate">
              <Sparkles className="w-4 h-4 shrink-0 text-amber-400" />
              <span className="truncate">
                Continue {savedPatientRelation}’s Care ({savedMedCount} med{savedMedCount === 1 ? '' : 's'})
              </span>
            </span>
            <span className="text-[10px] text-slate-400 shrink-0">by {savedCaregiverName} →</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 pt-1">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>1 patient per phone • Zero login • Zero API keys</span>
        </div>
      </div>
    </div>
  );
};
