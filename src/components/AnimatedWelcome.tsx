import React, { useEffect, useRef, useState } from 'react';
import { Mic, Sparkles, Trash2 } from 'lucide-react';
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
}

interface Point3D {
  x: number;
  y: number;
  z: number;
  group: 'SUPPORTER' | 'ELDER' | 'BRIDGE' | 'GRID';
}

/**
 * Builds a 3D topological point-cloud & contour sculpture:
 * - Left figure: Elder (slightly stooped posture with walking staff & topological rings)
 * - Right figure: Young supporter / child extending an arm around the elder's shoulder
 * - Connecting topological care bridge & ground grid in pure black-and-white monochrome
 */
function buildTopologicalSculpture(): Point3D[] {
  const pts: Point3D[] = [];

  // 1. Topological Ground Field
  for (let gx = -1.4; gx <= 1.4; gx += 0.2) {
    for (let gz = -1.0; gz <= 1.0; gz += 0.2) {
      const dist = Math.sqrt(gx * gx + gz * gz);
      const gy = 0.72 + Math.sin(dist * 5) * 0.04;
      pts.push({ x: gx, y: gy, z: gz, group: 'GRID' });
    }
  }

  // Helper to add a 3D topological ring-stack (cylinder/ellipsoid)
  const addTopoLimb = (
    cx: number,
    cyTop: number,
    cyBot: number,
    rx: number,
    rz: number,
    rings: number,
    ptsPerRing: number,
    group: Point3D['group'],
    leanX = 0
  ) => {
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const y = cyTop + (cyBot - cyTop) * t;
      const tap = 0.85 + 0.15 * Math.sin(t * Math.PI);
      for (let i = 0; i < ptsPerRing; i++) {
        const a = (i / ptsPerRing) * Math.PI * 2;
        pts.push({
          x: cx + leanX * t + Math.cos(a) * rx * tap,
          y,
          z: Math.sin(a) * rz * tap,
          group,
        });
      }
    }
  };

  // Helper to add a 3D topological head sphere
  const addTopoSphere = (cx: number, cy: number, cz: number, rad: number, group: Point3D['group']) => {
    for (let lat = -3; lat <= 3; lat++) {
      const theta = (lat / 3.5) * (Math.PI / 2);
      const rRing = Math.cos(theta) * rad;
      const y = cy + Math.sin(theta) * rad;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        pts.push({
          x: cx + Math.cos(a) * rRing,
          y,
          z: cz + Math.sin(a) * rRing,
          group,
        });
      }
    }
  };

  // 2. ELDER FIGURE (Left, gently leaning, supported)
  addTopoSphere(-0.36, -0.34, 0, 0.16, 'ELDER'); // Elder head
  addTopoLimb(-0.4, -0.15, 0.38, 0.18, 0.14, 9, 14, 'ELDER', 0.05); // Elder torso
  addTopoLimb(-0.42, 0.38, 0.72, 0.11, 0.11, 6, 10, 'ELDER', 0.02); // Elder legs
  // Elder walking cane on far left
  addTopoLimb(-0.68, 0.05, 0.72, 0.025, 0.025, 10, 6, 'ELDER', 0);

  // 3. YOUNG SUPPORTER FIGURE (Right, upright, guiding & supporting)
  addTopoSphere(0.34, -0.48, 0, 0.16, 'SUPPORTER'); // Young head
  addTopoLimb(0.36, -0.29, 0.34, 0.2, 0.15, 10, 14, 'SUPPORTER', -0.02); // Torso
  addTopoLimb(0.35, 0.34, 0.72, 0.12, 0.12, 6, 10, 'SUPPORTER', 0); // Legs

  // 4. SUPPORTING ARM & CARE BRIDGE (Connecting Young Supporter to Elder's shoulder)
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const bx = 0.28 * (1 - t) + -0.32 * t;
    const by = -0.22 + Math.sin(t * Math.PI) * -0.08;
    for (let ring = 0; ring < 8; ring++) {
      const a = (ring / 8) * Math.PI * 2;
      pts.push({
        x: bx + Math.cos(a) * 0.05,
        y: by + Math.sin(a) * 0.05,
        z: Math.sin(a) * 0.06,
        group: 'BRIDGE',
      });
    }
  }

  return pts;
}

const SCULPTURE_POINTS = buildTopologicalSculpture();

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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [typedSub, setTypedSub] = useState('');

  useEffect(() => {
    const full = 'VOICE · VISION · ELDER SUPPORT';
    let idx = 0;
    const t = setInterval(() => {
      idx++;
      setTypedSub(full.slice(0, idx));
      if (idx >= full.length) clearInterval(t);
    }, 45);
    return () => clearInterval(t);
  }, []);

  // 60 FPS 3D Black & White Topological Point-Cloud & Wireframe Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let angleY = -0.35;
    let time = 0;

    const render = () => {
      time += 0.025;
      angleY += 0.009;
      const w = canvas.width;
      const h = canvas.height;

      // Pure high-contrast black background
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, w, h);

      // Subtle topological contour background rings
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let r = 28; r < 150; r += 22) {
        ctx.beginPath();
        ctx.ellipse(
          w / 2,
          h / 2,
          r + Math.sin(time + r) * 4,
          r * 0.62,
          angleY * 0.2,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(0.18);
      const sinX = Math.sin(0.18);
      const fov = 240;

      const projected: Array<{
        px: number;
        py: number;
        pz: number;
        group: Point3D['group'];
      }> = [];

      for (const p of SCULPTURE_POINTS) {
        const pulseY =
          p.group === 'BRIDGE' ? p.y + Math.sin(time * 2 + p.x * 4) * 0.02 : p.y;
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.z * cosY + p.x * sinY;
        const y2 = pulseY * cosX - z1 * sinX;
        const z2 = z1 * cosX + pulseY * sinX + 2.35;

        const scale = fov / Math.max(0.5, z2);
        projected.push({
          px: w / 2 + x1 * scale,
          py: h / 2 + y2 * scale,
          pz: z2,
          group: p.group,
        });
      }

      // Depth-sort back-to-front
      projected.sort((a, b) => b.pz - a.pz);

      // Draw topological mesh connections between nearby points
      ctx.lineWidth = 0.75;
      for (let i = 0; i < projected.length; i += 2) {
        const a = projected[i];
        if (a.group === 'GRID') continue;
        const b = projected[(i + 1) % projected.length];
        const dx = a.px - b.px;
        const dy = a.py - b.py;
        const d2 = dx * dx + dy * dy;
        if (d2 < 320) {
          const alpha = Math.max(0.08, Math.min(0.45, (3.1 - a.pz) * 0.35));
          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(a.px, a.py);
          ctx.lineTo(b.px, b.py);
          ctx.stroke();
        }
      }

      // Draw 3D topological nodes in crisp monochrome white/silver
      for (const pt of projected) {
        const depthAlpha = Math.max(0.14, Math.min(0.98, (3.25 - pt.pz) * 0.72));
        const radius =
          pt.group === 'GRID'
            ? 1.0
            : pt.group === 'BRIDGE'
            ? 2.1
            : Math.max(1.1, (3.1 - pt.pz) * 1.35);

        ctx.fillStyle =
          pt.group === 'GRID'
            ? `rgba(255, 255, 255, ${depthAlpha * 0.35})`
            : `rgba(255, 255, 255, ${depthAlpha})`;
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-between text-center py-2 gap-3.5 bg-black text-white rounded-3xl p-3 border border-white/15">
      {/* 3D Black & White Topological Viewport */}
      <div className="relative w-full rounded-2xl overflow-hidden border border-white/20 bg-black shadow-2xl">
        <canvas
          ref={canvasRef}
          width={360}
          height={210}
          className="w-full h-[200px] object-cover block"
        />
        <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between pointer-events-none">
          <span className="px-2 py-0.5 rounded bg-white text-black font-mono text-[9px] font-black tracking-widest uppercase">
            3D TOPO · CARE MESH
          </span>
          <span className="px-2 py-0.5 rounded bg-black/80 text-white/80 border border-white/20 font-mono text-[9px] tracking-widest">
            EYES + EARS + VOICE
          </span>
        </div>
      </div>

      {/* Topological Monochrome Typography Header */}
      <div className="space-y-1 px-2">
        <div className="font-mono text-[10px] tracking-[0.25em] text-neutral-400 uppercase min-h-[16px]">
          {typedSub}
        </div>
        <h2 className="text-3xl font-black tracking-[0.14em] uppercase text-white font-mono">
          DRISHTI<span className="underline decoration-2 underline-offset-4">DAWA</span>
        </h2>
        <p className="text-xs text-neutral-300 max-w-[300px] mx-auto leading-relaxed">
          Speak in Hindi, English, or Marathi. Hold any medicine strip to the camera—reads small print & protects your elders.
        </p>
      </div>

      {/* Primary Monochrome 3D Action Orb */}
      <div className="flex flex-col items-center gap-2.5 w-full">
        <button
          type="button"
          onClick={onStartFreshSetup}
          className="relative group w-32 h-32 rounded-full bg-white text-black flex flex-col items-center justify-center shadow-[0_0_40px_rgba(255,255,255,0.35)] hover:scale-105 active:scale-95 transition-all border-4 border-neutral-300"
        >
          <span className="absolute inset-0 rounded-full border-2 border-white animate-ping opacity-25" />
          <Mic className="w-9 h-9 stroke-[2.5] mb-1" />
          <span className="font-mono font-black text-xs tracking-wider uppercase">Start New</span>
          <span className="font-mono text-[9px] font-bold opacity-75">VOICE SETUP</span>
        </button>

        {/* Continue Current Active Profile */}
        {hasSavedProfile && (
          <button
            type="button"
            onClick={onOpenExistingCompanion}
            className="w-full py-2.5 px-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-white/30 text-xs font-mono font-bold text-white flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 truncate">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                OPEN {savedPatientRelation.toUpperCase()} ({savedMedCount} MEDS)
              </span>
            </span>
            <span className="text-[10px] text-neutral-400 shrink-0">{savedCaregiverName} →</span>
          </button>
        )}

        {/* Saved Care Database Sessions List */}
        {savedSessions.length > 0 && (
          <div className="w-full bg-neutral-950 border border-white/15 rounded-xl p-2.5 text-left space-y-1.5 max-h-[115px] overflow-y-auto">
            <div className="font-mono text-[9px] tracking-widest uppercase text-neutral-400">
              SAVED CARE DATABASE ({savedSessions.length})
            </div>
            {savedSessions.map((sess) => (
              <div
                key={sess.id}
                className="flex items-center justify-between gap-2 py-1 border-t border-white/10 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => onLoadSession(sess)}
                  className="flex-1 text-left truncate hover:underline font-mono text-white"
                >
                  {sess.profile.patientRelation} ({sess.profile.patientCondition || 'Care'}) ·{' '}
                  {sess.prescriptions.length} pill{sess.prescriptions.length === 1 ? '' : 's'}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSession(sess.id)}
                  className="p-1 text-neutral-400 hover:text-white"
                  title="Delete saved setup"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
