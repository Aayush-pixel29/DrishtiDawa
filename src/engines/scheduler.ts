import type { PrescriptionItem } from '../data/prescriptions';

/** Parses labels like "2:00 PM", "9 AM", "2:00 p.m.", "9:00 AM daily", or 24h "14:30". Returns 24h hour/minute or null. */
export function parseClockTime(label: string): { hour: number; minute: number } | null {
  const s = (label || '')
    .trim()
    .replace(/\b(a\.m\.|p\.m\.)/gi, (m) => (m[0].toLowerCase() === 'a' ? 'AM' : 'PM'))
    .replace(/\b(daily|every\s*day|before\s+lunch|after\s+lunch|after\s+dinner|before\s+dinner|after\s+breakfast)\b/gi, '')
    .trim();
  const m12 = s.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  if (m12) {
    const h12 = parseInt(m12[1], 10);
    const minute = m12[2] ? parseInt(m12[2], 10) : 0;
    if (h12 < 1 || h12 > 12 || minute > 59) return null;
    let hour = h12 % 12;
    if (m12[3].toUpperCase() === 'PM') hour += 12;
    return { hour, minute };
  }
  const m24 = s.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m24) {
    const hour = parseInt(m24[1], 10);
    const minute = parseInt(m24[2], 10);
    if (hour >= 0 && hour <= 23 && minute <= 59) return { hour, minute };
  }
  return null;
}

export interface SchedulerOptions {
  getMeds: () => PrescriptionItem[];
  onDue: (med: PrescriptionItem) => void;
  onMissedEscalation?: (med: PrescriptionItem) => void;
  now?: () => Date;
  pollMs?: number;
  /** A dose still PENDING is announced if we are within this many minutes after its time. */
  graceMinutes?: number;
  /** Escalate to caregiver if still PENDING this many minutes after scheduled time. */
  escalationMinutes?: number;
}

const FIRED_STORAGE_KEY = 'drishti_scheduler_fired_v2';
const SNOOZE_STORAGE_KEY = 'drishti_scheduler_snooze_v2';

export const localDayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Automatically resets daily doses marked 'TAKEN' on a previous calendar day back to 'PENDING'
 * so multi-day courses (3D/7D/30D) continue reminding reliably on Day 2+.
 */
export function resetStaleDailyDoses(
  meds: PrescriptionItem[],
  now: Date = new Date()
): { meds: PrescriptionItem[]; changed: boolean } {
  const todayKey = localDayKey(now);
  let changed = false;
  const next = meds.map((m) => {
    if (m.status === 'TAKEN' && m.lastTakenDayKey && m.lastTakenDayKey !== todayKey) {
      changed = true;
      return { ...m, status: 'PENDING' as const };
    }
    return m;
  });
  return { meds: next, changed };
}

function loadMap(key: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function saveMap(key: string, map: Record<string, number>) {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function snoozeMedicineReminder(medId: string, minutes = 10): number {
  const until = Date.now() + minutes * 60_000;
  const snoozes = loadMap(SNOOZE_STORAGE_KEY);
  snoozes[medId] = until;
  saveMap(SNOOZE_STORAGE_KEY, snoozes);
  return until;
}

export function clearMedicineSnooze(medId: string): void {
  const snoozes = loadMap(SNOOZE_STORAGE_KEY);
  if (medId in snoozes) {
    delete snoozes[medId];
    saveMap(SNOOZE_STORAGE_KEY, snoozes);
  }
}

/**
 * Persistent wall-clock medicine scheduler with:
 * - LocalStorage fired/escalated tracking (survives page reload & PWA cold-launch)
 * - Snooze (+10 min) support
 * - 15-minute missed-dose caregiver escalation (with cross-midnight support)
 * - Immediate visibilitychange + focus catch-up when phone wakes up!
 */
export function startMedicineScheduler(o: SchedulerOptions): () => void {
  const now = o.now ?? (() => new Date());
  const graceMs = (o.graceMinutes ?? 45) * 60_000;
  const escalateMs = (o.escalationMinutes ?? 15) * 60_000;

  const pass = () => {
    const t = now();
    const tMs = t.getTime();
    const day = localDayKey(t);
    const yesterday = new Date(tMs - 86_400_000);
    const yesterdayKey = localDayKey(yesterday);
    const fired = loadMap(FIRED_STORAGE_KEY);
    const snoozes = loadMap(SNOOZE_STORAGE_KEY);
    let firedVoiceAnnouncement = false;

    for (const med of o.getMeds()) {
      if (med.status !== 'PENDING') continue;

      // 1. Check active Snooze expiry first
      const snoozeUntil = snoozes[med.id];
      if (snoozeUntil) {
        if (tMs >= snoozeUntil) {
          delete snoozes[med.id];
          saveMap(SNOOZE_STORAGE_KEY, snoozes);
          if (!firedVoiceAnnouncement) {
            firedVoiceAnnouncement = true;
            o.onDue(med);
            return;
          }
        }
        continue; // Still snoozed
      }

      const clock = parseClockTime(med.scheduledTime);
      if (!clock) continue;

      // Evaluate today's schedule, plus yesterday's late-night schedule across midnight
      const candidates: Array<{ due: Date; keyDay: string }> = [];
      const dueToday = new Date(t);
      dueToday.setHours(clock.hour, clock.minute, 0, 0);
      candidates.push({ due: dueToday, keyDay: day });

      const dueYesterday = new Date(dueToday.getTime() - 86_400_000);
      if (tMs - dueYesterday.getTime() <= graceMs + escalateMs) {
        candidates.push({ due: dueYesterday, keyDay: yesterdayKey });
      }

      for (const { due, keyDay } of candidates) {
        const lateMs = tMs - due.getTime();
        const dueKey = `due:${med.id}:${keyDay}`;
        const escKey = `esc:${med.id}:${keyDay}`;

        if (!firedVoiceAnnouncement && lateMs >= 0 && lateMs <= graceMs && !fired[dueKey]) {
          fired[dueKey] = tMs;
          saveMap(FIRED_STORAGE_KEY, fired);
          firedVoiceAnnouncement = true;
          o.onDue(med);
          return;
        }

        if (lateMs >= escalateMs && lateMs <= graceMs + escalateMs && !fired[escKey] && o.onMissedEscalation) {
          fired[escKey] = tMs;
          saveMap(FIRED_STORAGE_KEY, fired);
          o.onMissedEscalation(med);
        }
      }
    }
  };

  // Immediate check + 10s poll + wake-up catch-up on visibilitychange / focus
  const initialTimer = setTimeout(pass, 1500);
  const id = setInterval(pass, o.pollMs ?? 10_000);
  const onWake = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      pass();
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onWake);
  if (typeof window !== 'undefined') window.addEventListener('focus', onWake);

  return () => {
    clearTimeout(initialTimer);
    clearInterval(id);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onWake);
    if (typeof window !== 'undefined') window.removeEventListener('focus', onWake);
  };
}
