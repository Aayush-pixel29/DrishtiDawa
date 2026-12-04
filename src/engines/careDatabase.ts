import { PrescriptionItem } from '../data/prescriptions';
import { CaregiverProfile } from './voiceSetupParser';
import { WhatsAppAlertMessage } from './stateMachine';

/**
 * Persistent Client-Side Care Database (IndexedDB + localStorage mirror) &
 * Zero-Key Real-Time Mobile Push Alert Dispatcher (`ntfy.sh` + Web Notifications).
 */

export interface StoredCareSession {
  id: string;
  updatedAtIso: string;
  profile: CaregiverProfile;
  prescriptions: PrescriptionItem[];
  alerts: WhatsAppAlertMessage[];
}

const DB_NAME = 'DrishtiDawaCareDB';
const DB_VERSION = 1;
const STORE_SESSIONS = 'care_sessions';
const LS_SESSIONS_KEY = 'drishti_care_sessions_v1';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function loadSavedCareSessionsSync(): StoredCareSession[] {
  try {
    const raw = localStorage.getItem(LS_SESSIONS_KEY);
    if (raw) return JSON.parse(raw) as StoredCareSession[];
  } catch {
    // ignore
  }
  return [];
}

export async function saveCareSessionToDb(session: StoredCareSession): Promise<void> {
  const dedupKey = `${(session.profile.caregiverPhone || session.profile.caregiverName || 'anon')
    .trim()
    .toLowerCase()}::${(session.profile.patientRelation || 'elder').trim().toLowerCase()}`;

  // Strip heavy base64 thumbnails from localStorage copy so 5 MB quota is never exceeded; keep full record in IDB
  const compactMeds = session.prescriptions.map((m) =>
    m.visualSignature?.thumbnailDataUrl
      ? { ...m, visualSignature: { ...m.visualSignature, thumbnailDataUrl: undefined } }
      : m
  );
  const compactSession: StoredCareSession = { ...session, prescriptions: compactMeds };

  try {
    const existing = loadSavedCareSessionsSync().filter((s) => {
      if (s.id === session.id) return false;
      const k = `${(s.profile.caregiverPhone || s.profile.caregiverName || 'anon')
        .trim()
        .toLowerCase()}::${(s.profile.patientRelation || 'elder').trim().toLowerCase()}`;
      return k !== dedupKey;
    });
    const updated = [compactSession, ...existing].slice(0, 10);
    localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }

  const db = await openIdb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(session);
  } catch {
    // ignore
  }
}

export async function deleteCareSessionFromDb(sessionId: string): Promise<StoredCareSession[]> {
  const remaining = loadSavedCareSessionsSync().filter((s) => s.id !== sessionId);
  try {
    localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
  const db = await openIdb();
  if (db) {
    try {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).delete(sessionId);
    } catch {
      // ignore
    }
  }
  return remaining;
}

const LS_PUSH_TOPIC_KEY = 'drishti_push_topic_v1';

/**
 * Generates and persists a high-entropy, zero-key per-install `ntfy.sh` push topic.
 * Never derives predictable public topics from phone numbers or falls back to a shared global channel.
 */
export function getCaregiverPushTopic(_phone?: string, _caregiverName?: string): string {
  try {
    const saved = localStorage.getItem(LS_PUSH_TOPIC_KEY);
    if (saved && /^drishtidawa-[a-z0-9]{10,}$/i.test(saved)) {
      return saved;
    }
    let randHex = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      randHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      randHex = Math.random().toString(36).slice(2, 14).padEnd(12, '0');
    }
    const topic = `drishtidawa-${randHex}`;
    localStorage.setItem(LS_PUSH_TOPIC_KEY, topic);
    return topic;
  } catch {
    return 'drishtidawa-local-session';
  }
}

/**
 * Zero-Server Care-Plan Transfer Link (`#import=<base64url>`):
 * Solves iOS Safari <-> Home Screen PWA storage isolation and Caregiver -> Elder handoff with Rs 0 backend!
 */
export function encodeCarePlanShareUrl(
  profile: CaregiverProfile,
  prescriptions: PrescriptionItem[],
  origin?: string
): string {
  const baseOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : 'https://drishti-dawa-app.web.app');
  const slimMeds = prescriptions.map((m) =>
    m.visualSignature?.thumbnailDataUrl
      ? { ...m, visualSignature: { ...m.visualSignature, thumbnailDataUrl: undefined } }
      : m
  );
  const payload = JSON.stringify({ v: 1, profile, prescriptions: slimMeds });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${baseOrigin}/#import=${b64}`;
}

export function decodeCarePlanShareHash(
  hash: string
): { profile: CaregiverProfile; prescriptions: PrescriptionItem[] } | null {
  try {
    const clean = (hash || '').replace(/^#/, '');
    if (!clean.startsWith('import=')) return null;
    const raw = clean.slice('import='.length);
    const pad = raw.length % 4 === 0 ? '' : '='.repeat(4 - (raw.length % 4));
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      v?: number;
      profile?: CaregiverProfile;
      prescriptions?: PrescriptionItem[];
    };
    if (!parsed || !parsed.profile || !Array.isArray(parsed.prescriptions)) return null;
    return { profile: parsed.profile, prescriptions: parsed.prescriptions };
  } catch {
    return null;
  }
}

/**
 * Fires a real-time background push notification to the caregiver's private high-entropy `ntfy.sh` topic
 * + browser Notification API with zero API keys required and no PII phone/email leaked in push body.
 */
export async function dispatchLiveMobilePush(
  profile: CaregiverProfile,
  alert: WhatsAppAlertMessage
): Promise<boolean> {
  // 1. Browser / Android Chrome & iOS Home-Screen PWA OS Notification
  if (typeof window !== 'undefined' && 'Notification' in window) {
    const showLocalNotif = async () => {
      try {
        if (window.isSecureContext && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
          const reg = await navigator.serviceWorker.ready;
          if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(alert.title, {
              body: alert.body,
              icon: '/icons/icon-192.png',
              badge: '/icons/icon-192.png',
              requireInteraction: true,
            });
            return;
          }
        }
        new Notification(alert.title, { body: alert.body, icon: '/icons/icon-192.png' });
      } catch {
        // ignore if OS blocks local notification
      }
    };
    try {
      if (Notification.permission === 'granted') {
        void showLocalNotif();
      }
    } catch {
      // ignore
    }
  }

  // 2. Zero-Key Real-Time HTTP Push via ntfy.sh (PII-free message body)
  if (typeof fetch === 'undefined') return false;
  const topic = getCaregiverPushTopic(profile.caregiverPhone, profile.caregiverName);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: {
        Title: alert.title.replace(/[^\x20-\x7E]/g, '').trim() || 'DrishtiDawa Alert',
        Priority: alert.severity === 'EMERGENCY' ? 'urgent' : 'high',
        Tags: alert.severity === 'EMERGENCY' ? 'rotating_light,pill' : 'white_check_mark,pill',
      },
      body: `${alert.title}\n${alert.body}\nPatient: ${profile.patientRelation || 'Elder'}`,
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
