import type { PrescriptionItem } from '../data/prescriptions';

/** Parses labels like "2:00 PM", "9 AM", "9:30 pm". Returns 24h hour/minute or null. */
export function parseClockTime(label: string): { hour: number; minute: number } | null {
  const m = (label || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!m) return null;
  const h12 = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  if (h12 < 1 || h12 > 12 || minute > 59) return null;
  let hour = h12 % 12;
  if (m[3].toUpperCase() === 'PM') hour += 12;
  return { hour, minute };
}

export interface SchedulerOptions {
  getMeds: () => PrescriptionItem[];
  onDue: (med: PrescriptionItem) => void;
  now?: () => Date;
  pollMs?: number;
  /** A dose still PENDING is announced if we are within this many minutes after its time. */
  graceMinutes?: number;
}

const localDayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Real clock-driven wake-up. Fires onDue(med) once per med per day when the local
 * time reaches med.scheduledTime. Doses already inside their window at arm-time are
 * pre-marked as fired (the caller announces those itself) to avoid a double announcement.
 * Returns a stop() function.
 */
export function startMedicineScheduler(o: SchedulerOptions): () => void {
  const now = o.now ?? (() => new Date());
  const graceMs = (o.graceMinutes ?? 30) * 60_000;
  const fired = new Set<string>();

  const pass = (announce: boolean) => {
    const t = now();
    const day = localDayKey(t);
    for (const med of o.getMeds()) {
      if (med.status !== 'PENDING') continue;
      const clock = parseClockTime(med.scheduledTime);
      if (!clock) continue;
      const due = new Date(t);
      due.setHours(clock.hour, clock.minute, 0, 0);
      const lateMs = t.getTime() - due.getTime();
      const key = `${med.id}:${day}`;
      if (lateMs >= 0 && lateMs <= graceMs && !fired.has(key)) {
        fired.add(key);
        if (announce) {
          o.onDue(med);
          return;
        }
      }
    }
  };

  pass(false);
  const id = setInterval(() => pass(true), o.pollMs ?? 10_000);
  return () => clearInterval(id);
}
