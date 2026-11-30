/**
 * Bedside "phone takes charge" presence.
 *
 * Browsers cannot run a true always-on Siri-style wake word in a PWA.
 * What we CAN do after the caregiver grants mic + motion once:
 *  - Keep the screen awake (Wake Lock) so the 2 PM reminder still fires.
 *  - Re-arm Web Speech whenever the tab becomes visible or the phone is picked up.
 *  - Soft-chime so an elder in the next room knows the phone is listening.
 */

export type PresenceReason = 'pickup' | 'visible' | 'focus';
export type PresenceCallback = (reason: PresenceReason) => void;

const PICKUP_COOLDOWN_MS = 9000;
const PICKUP_DELTA_G = 4.2;

class BedsidePresence {
  private enabled = false;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private onNearby: PresenceCallback | null = null;
  private lastPickupAt = 0;
  private motionAttached = false;

  setCallback(cb: PresenceCallback | null) {
    this.onNearby = cb;
  }

  async enable() {
    this.enabled = true;
    await this.requestWakeLock();
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('focus', this.onFocus);
    window.addEventListener('pageshow', this.onFocus);
    this.attachMotionIfAllowed();
  }

  disable() {
    this.enabled = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('focus', this.onFocus);
    window.removeEventListener('pageshow', this.onFocus);
    this.detachMotion();
    void this.releaseWakeLock();
  }

  /**
   * iOS requires this inside a tap/click. Android grants DeviceMotion without a prompt.
   */
  async requestMotionPermission(): Promise<boolean> {
    try {
      const DME = DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<string>;
      };
      if (typeof DME.requestPermission === 'function') {
        const res = await DME.requestPermission();
        if (res !== 'granted') return false;
      }
      this.attachMotionIfAllowed();
      return true;
    } catch {
      return false;
    }
  }

  private attachMotionIfAllowed() {
    if (this.motionAttached || typeof window === 'undefined') return;
    window.addEventListener('devicemotion', this.onMotion, { passive: true });
    this.motionAttached = true;
  }

  private detachMotion() {
    if (!this.motionAttached) return;
    window.removeEventListener('devicemotion', this.onMotion);
    this.motionAttached = false;
  }

  private onMotion = (event: DeviceMotionEvent) => {
    if (!this.enabled) return;
    const a = event.accelerationIncludingGravity;
    if (!a) return;
    const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
    const delta = Math.abs(mag - 9.81);
    const now = Date.now();
    if (delta < PICKUP_DELTA_G || now - this.lastPickupAt < PICKUP_COOLDOWN_MS) return;
    this.lastPickupAt = now;
    this.onNearby?.('pickup');
  };

  private onVisibility = () => {
    if (!this.enabled) return;
    if (document.visibilityState === 'visible') {
      void this.requestWakeLock();
      this.onNearby?.('visible');
    }
  };

  private onFocus = () => {
    if (!this.enabled) return;
    void this.requestWakeLock();
    this.onNearby?.('focus');
  };

  private async requestWakeLock() {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (!nav.wakeLock?.request) return;
      this.wakeLock = await nav.wakeLock.request('screen');
    } catch {
      this.wakeLock = null;
    }
  }

  private async releaseWakeLock() {
    try {
      await this.wakeLock?.release();
    } catch {
      // ignore
    }
    this.wakeLock = null;
  }
}

export const bedsidePresence = new BedsidePresence();
