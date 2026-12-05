import { AppNotification } from '../types/erizq';

const SOUND_ENABLED_KEY = 'erizq_notif_sound_enabled_v1';

let sharedAudioCtx: AudioContext | null = null;
let unlockListenersInstalled = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio API on the very first user tap/click/keypress so incoming
 * real-time notifications can always play audio immediately on desktop & mobile.
 */
export function installAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || unlockListenersInstalled) return;
  unlockListenersInstalled = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // ignore
      });
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_ENABLED_KEY);
    if (raw === null) return true; // Enabled by default
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
  wave: OscillatorType = 'sine',
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.03);
}

/**
 * Plays a crisp, executive synthesized chime via Web Audio API.
 * Distinct tones for new branch reports vs urgent amendment/alert notifications.
 */
export async function playNotificationSound(
  type: AppNotification['type'] = 'report',
): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (type === 'amendment' || type === 'missing') {
      // Attention-grabbing triple chime (A5 -> F#5 -> C#6)
      scheduleTone(ctx, 880, 0, 0.22, 0.24, 'triangle');
      scheduleTone(ctx, 739.99, 0.14, 0.22, 0.22, 'triangle');
      scheduleTone(ctx, 1108.73, 0.28, 0.36, 0.26, 'sine');
      scheduleTone(ctx, 2217.46, 0.28, 0.28, 0.07, 'sine');
    } else if (type === 'report') {
      // Crisp luxury two-tone ascending chime (E5 -> B5 + soft octave shimmer)
      scheduleTone(ctx, 659.25, 0, 0.24, 0.24, 'sine');
      scheduleTone(ctx, 1318.51, 0, 0.20, 0.06, 'sine');
      scheduleTone(ctx, 987.77, 0.15, 0.42, 0.28, 'sine');
      scheduleTone(ctx, 1975.53, 0.15, 0.32, 0.07, 'sine');
    } else {
      // Gentle single executive bell (G5 -> D6)
      scheduleTone(ctx, 783.99, 0, 0.28, 0.22, 'sine');
      scheduleTone(ctx, 1174.66, 0.12, 0.32, 0.16, 'sine');
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(type === 'amendment' ? [140, 70, 140, 70, 140] : [130, 60, 130]);
      } catch {
        // ignore vibration restrictions
      }
    }

    return true;
  } catch {
    return false;
  }
}

export type DeviceNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function getDeviceNotificationPermission(): DeviceNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestDeviceNotificationPermission(): Promise<DeviceNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return window.Notification.permission;
  }
}

/**
 * Triggers a native OS/browser notification banner (with icon & sound) when permission is granted.
 * Uses ServiceWorkerRegistration.showNotification when available (required on Android PWA),
 * with seamless fallback to window.Notification on desktop browsers.
 */
export async function showDeviceNotification(
  title: string,
  body: string,
  link?: string,
  tag?: string,
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: tag || `erizq-${Date.now()}`,
    silent: false,
    data: { link: link || '/dashboard' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to direct Notification constructor
  }

  try {
    const n = new window.Notification(title, options);
    n.onclick = () => {
      window.focus();
      if (link && window.location.pathname !== link) {
        window.location.assign(link);
      }
      n.close();
    };
  } catch {
    // ignore in restricted iframes
  }
}
