import { useCallback, useEffect, useState } from 'react';

/**
 * Rest alerts: a "Rest's up" notification from the push server
 * (push-server/), so it arrives with the phone locked or Spotify in front.
 * A home-screen app can't schedule a notification by itself, so the phone
 * tells the server "ping me in N ms" when a rest starts, and "never mind"
 * when it's skipped. It's the app's only rest alert: the app plays no
 * sound, so it never stops your music. Everything fails silently: no signal
 * means no alert, and the rest bar still counts down.
 *
 * Only on this phone: the on/off choice and the push address live in
 * localStorage, not the database or backups.
 */

/** The deployed push server. Empty hides rest alerts. */
const DEPLOYED_URL = 'https://gym-log-push.indianahaydensmith.workers.dev';
const PUSH_URL: string = import.meta.env.VITE_PUSH_URL ?? DEPLOYED_URL;

const KEY = 'gym-log.rest-alerts';

interface Stored {
  /** Random id for this phone: which alarm on the server is ours. */
  device: string;
  /** The push subscription (endpoint + keys), as PushSubscription.toJSON(). */
  subscription: PushSubscriptionJSON | null;
  /** The server's public key, cached so the tap that turns alerts on doesn't wait for it. */
  serverKey: string | null;
  lastSeq: number;
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Stored;
  } catch {
    // No storage: alerts stay off.
  }
  const fresh: Stored = { device: randomId(), subscription: null, serverKey: null, lastSeq: 0 };
  try {
    localStorage.setItem(KEY, JSON.stringify(fresh));
  } catch {
    // Ignore.
  }
  return fresh;
}

function store(update: Partial<Stored>) {
  const next = { ...load(), ...update };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Ignore.
  }
  return next;
}

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Each request gets a bigger number, so the server can ignore ones that arrive late. */
function nextSeq() {
  const seq = Math.max(Date.now(), load().lastSeq + 1);
  store({ lastSeq: seq });
  return seq;
}

function post(path: string, body: object) {
  try {
    // No Content-Type header: a plain-text body is a "simple" request, so no
    // CORS preflight, and `keepalive` lets it finish if you switch apps straight away.
    void fetch(`${PUSH_URL}${path}`, { method: 'POST', body: JSON.stringify(body), keepalive: true }).catch(() => {});
  } catch {
    // Ignore.
  }
}

function isOn(): boolean {
  return !!PUSH_URL && !!load().subscription;
}

/** Asks for "Rest's up" in `delayMs`, replacing any alert already asked for. */
export function scheduleRestAlert(delayMs: number, body = 'Time for your next set') {
  if (!isOn()) return;
  const { device, subscription } = load();
  post('/schedule', { device, seq: nextSeq(), delayMs: Math.round(delayMs), subscription, title: "Rest's up", body });
}

/** Cancels the alert asked for, if any. */
export function cancelRestAlert() {
  if (!isOn()) return;
  post('/cancel', { device: load().device, seq: nextSeq() });
}

export type AlertsState =
  /** The push server isn't set up (no URL). */
  | 'unconfigured'
  /** This browser can't do Web Push. */
  | 'unsupported'
  /** iPhone in a Safari tab: only the home-screen app can get notifications. */
  | 'install'
  /** Notifications were turned off for the app in iOS Settings. */
  | 'blocked'
  | 'off'
  | 'on';

function baseState(): AlertsState | null {
  if (!PUSH_URL) return 'unconfigured';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return ios && !standalone ? 'install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  return null;
}

function b64urlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function fetchServerKey(): Promise<string | null> {
  try {
    const res = await fetch(`${PUSH_URL}/key`);
    const { publicKey } = (await res.json()) as { publicKey?: string };
    if (typeof publicKey === 'string') {
      store({ serverKey: publicKey });
      return publicKey;
    }
  } catch {
    // Offline: try again next time.
  }
  return load().serverKey;
}

/**
 * Keeps the saved push address in step with the phone's (iOS can replace or
 * drop it). Runs when the app opens and when Settings opens.
 */
export async function refreshPushSubscription(): Promise<void> {
  if (baseState() || !load().subscription) return;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    store({ subscription: sub ? sub.toJSON() : null });
  } catch {
    // Leave it as it was.
  }
}

/** Rest alerts for the Settings screen: where they're at, and turning them on and off. */
export function useRestAlerts() {
  const [state, setState] = useState<AlertsState>(() => baseState() ?? (isOn() ? 'on' : 'off'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Get the server key ready before the tap, and check the subscription is still alive.
  useEffect(() => {
    if (baseState()) return;
    void fetchServerKey();
    void refreshPushSubscription().then(() => setState(baseState() ?? (isOn() ? 'on' : 'off')));
  }, []);

  const turnOn = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      // Must be first in the tap: iOS only asks from a tap.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off');
        return;
      }
      const key = load().serverKey ?? (await fetchServerKey());
      if (!key) throw new Error('Couldn’t reach the alert server. Check your connection and try again.');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) });
      store({ subscription: sub.toJSON() });
      setState('on');
    } catch (err) {
      setError(err instanceof Error && err.message.startsWith('Couldn’t') ? err.message : 'Couldn’t turn on rest alerts. Try again.');
    } finally {
      setBusy(false);
    }
  }, []);

  const turnOff = useCallback(async () => {
    cancelRestAlert();
    store({ subscription: null });
    setState('off');
    try {
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
    } catch {
      // Already gone.
    }
  }, []);

  /** Sends a test alert in 10 seconds: time to lock the phone. */
  const test = useCallback(() => scheduleRestAlert(10_000, 'Test alert: this is what you’ll get when a rest is up'), []);

  return { state, busy, error, turnOn, turnOff, test };
}

function sameKey(sub: PushSubscription, key: string): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current);
  const b = b64urlToBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
