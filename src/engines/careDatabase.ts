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
  try {
    const existing = loadSavedCareSessionsSync().filter((s) => s.id !== session.id);
    const updated = [session, ...existing].slice(0, 10);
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

/**
 * Generates the caregiver's unique, zero-key real-time mobile push topic on `ntfy.sh`.
 * Subscribing to `https://ntfy.sh/<topic>` on any phone delivers instant push alerts!
 */
export function getCaregiverPushTopic(phone: string, caregiverName: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '').slice(-10);
  const slug = (caregiverName || 'family').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `drishtidawa-${slug || 'care'}-${digits || 'live'}`;
}

/**
 * Fires a real-time background push notification to the caregiver's mobile topic (`ntfy.sh`)
 * + browser Notification API with zero API keys required.
 */
export async function dispatchLiveMobilePush(
  profile: CaregiverProfile,
  alert: WhatsAppAlertMessage
): Promise<boolean> {
  // 1. Browser / Android Chrome & iOS Home-Screen PWA OS Notification
  if (typeof window !== 'undefined' && 'Notification' in window) {
    const showLocalNotif = async () => {
      try {
        if ('serviceWorker' in navigator) {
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
      } else if (Notification.permission !== 'denied') {
        Promise.resolve(Notification.requestPermission())
          .then((perm) => {
            if (perm === 'granted') void showLocalNotif();
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  // 2. Zero-Key Real-Time HTTP Push via ntfy.sh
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
      body: `${alert.title}\n${alert.body}\nCaregiver: ${profile.caregiverName || 'Family'} (${profile.caregiverPhone || ''} ${profile.caregiverEmail || ''})`,
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
