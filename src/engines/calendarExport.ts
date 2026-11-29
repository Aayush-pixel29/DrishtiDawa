import { PrescriptionItem } from '../data/prescriptions';
import { parseClockTime } from './scheduler';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsLocalDateTime(d: Date): string {
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `T${pad2(d.getHours())}${pad2(d.getMinutes())}00`
  );
}

/**
 * Generates an RFC 5545 .ics Calendar file with daily RRULE + VALARM (audio & display)
 * so both iPhone (iOS Calendar) and Android (Google Calendar) fire 100% OS-level offline alarms
 * even when the phone is locked, offline, or the browser is closed.
 */
export function buildMedicineAlarmsIcs(
  prescriptions: PrescriptionItem[],
  patientRelation = 'Grandfather'
): string {
  const now = new Date();
  const stamp = formatIcsLocalDateTime(now);
  const events: string[] = [];

  for (const med of prescriptions) {
    const parsed = parseClockTime(med.scheduledTime);
    if (!parsed) continue;
    const start = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      parsed.hour,
      parsed.minute,
      0
    );
    const end = new Date(start.getTime() + 15 * 60_000);
    const days = Math.max(1, med.courseDays || 7);
    const nick = med.elderNickname ? ` ("${med.elderNickname}")` : '';
    const summary = `DrishtiDawa: ${med.name} ${med.dosage}${nick}`.replace(/[,;\r\n]/g, ' ').trim();
    const desc =
      `${patientRelation}'s scheduled dose (${med.stripLabel}). ${med.doseInstruction || 'Take 1 tablet with water.'} Open DrishtiDawa to verify strip before taking.`
        .replace(/[\r\n]/g, ' ')
        .trim();

    events.push(
      [
        'BEGIN:VEVENT',
        `UID:drishtidawa-${med.id}@drishtidawa.app`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${formatIcsLocalDateTime(start)}`,
        `DTEND:${formatIcsLocalDateTime(end)}`,
        `RRULE:FREQ=DAILY;COUNT=${days}`,
        `SUMMARY:${summary}`,
        `DESCRIPTION:${desc}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${summary}`,
        'TRIGGER:-PT0M',
        'END:VALARM',
        'BEGIN:VALARM',
        'ACTION:AUDIO',
        'TRIGGER:-PT0M',
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n')
    );
  }

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DrishtiDawa//Medication Companion//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadMedicineAlarmsIcs(
  prescriptions: PrescriptionItem[],
  patientRelation = 'Grandfather'
): boolean {
  if (!prescriptions.length || typeof document === 'undefined') return false;
  const ics = buildMedicineAlarmsIcs(prescriptions, patientRelation);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'DrishtiDawa-Alarms.ics';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}
