import { useEffect } from 'react';

/**
 * The "rest's up" sound. iOS only lets a page play audio after the user has
 * tapped something, so `unlockSound` runs inside a tap (any tap during a live
 * workout, see `useSoundUnlock`) and the sound can play later. Everything is
 * feature-detected and fails silently. Web Audio follows the silent switch,
 * can't be louder than the media volume, and only plays while the app is on
 * screen. There's no vibration (iOS doesn't support it).
 *
 * "Beep in silent mode" (Settings, this phone only) switches the page's audio
 * session to "playback" just for the beep: that ignores the silent switch,
 * but iOS may pause other apps' music for it instead of mixing. It goes back
 * to "auto" straight after, so taps that unlock audio never pause music.
 */
let ctx: AudioContext | null = null;

const LOUD_KEY = 'gym-log.beep-in-silent';

/** Safari's Audio Session API (iOS 16.4+), where there is one. */
function audioSession(): { type: string } | undefined {
  return (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
}

/** This browser can choose how its audio mixes with other apps (so "Beep in silent mode" can work). */
export function canBeepInSilentMode(): boolean {
  return audioSession() !== undefined;
}

export function beepInSilentMode(): boolean {
  try {
    return localStorage.getItem(LOUD_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBeepInSilentMode(on: boolean) {
  try {
    if (on) localStorage.setItem(LOUD_KEY, '1');
    else localStorage.removeItem(LOUD_KEY);
  } catch {
    // No storage: stays off.
  }
}

let restoreTimer: ReturnType<typeof setTimeout> | undefined;

/** Before a beep: "playback" if asked for, so the silent switch doesn't mute it. */
function enterBeepSession() {
  const session = audioSession();
  if (!session || !beepInSilentMode()) return;
  clearTimeout(restoreTimer);
  try {
    session.type = 'playback';
  } catch {
    // Not allowed: the beep plays as before.
  }
}

/**
 * After a beep: back to the default. "playback" pauses other apps' music, so
 * the audio is also suspended, leaving the page with nothing playing: that's
 * when iOS ends the page's audio session and can tell the music app it may
 * carry on. The next tap (or the next beep) resumes it.
 */
function leaveBeepSessionAfter(ms: number) {
  const session = audioSession();
  if (!session || session.type === 'auto') return;
  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(() => {
    const c = ctx;
    const restore = () => {
      try {
        session.type = 'auto';
      } catch {
        // Ignore.
      }
    };
    if (c && c.state === 'running') void c.suspend().then(restore, restore);
    else restore();
  }, ms);
}

export function unlockSound() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    // A silent sample played inside the tap is what unlocks audio on iOS.
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // No sound, then.
  }
}

/**
 * Unlocks audio on every tap while `enabled` (a live workout). iOS suspends
 * the audio when you switch to another app or lock the phone, so the next tap
 * after coming back gets it going again, not just ✓ and +30 s.
 */
export function useSoundUnlock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    // A finger tap only counts as a gesture on touchend/pointerup (pointerdown only for a mouse).
    const events = ['touchend', 'pointerup', 'pointerdown'] as const;
    events.forEach((e) => document.addEventListener(e, unlockSound, { capture: true, passive: true }));
    return () => events.forEach((e) => document.removeEventListener(e, unlockSound, { capture: true }));
  }, [enabled]);
}

/**
 * Three bright beeps, twice: loud and high-pitched so it cuts through music on
 * a phone speaker. If iOS suspended the audio, it tries to resume first. Does
 * nothing if audio was never unlocked.
 */
export function playReadySound() {
  try {
    if (!ctx) return;
    enterBeepSession();
    if (ctx.state === 'running') {
      beep(ctx);
      return;
    }
    const c = ctx;
    void c
      .resume()
      .then(() => {
        if (c.state === 'running') beep(c);
        else leaveBeepSessionAfter(0);
      })
      .catch(() => leaveBeepSessionAfter(0));
  } catch {
    // No sound, then.
  }
}

const NOTES = [2093, 2637, 2093]; // C7 E7 C7: phone speakers are loudest up here.
const BEEP = 0.13;
const GAP = 0.06;
const PAUSE = 0.35;

function beep(c: AudioContext) {
  // Square waves have lots of harmonics, so they sound louder than a pure tone
  // at the same level; the low-pass takes off the harshest edge. The
  // compressor keeps the peaks from clipping.
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 7000;
  const compressor = c.createDynamicsCompressor();
  compressor.threshold.value = -6;
  compressor.ratio.value = 12;
  const master = c.createGain();
  master.gain.value = 0.9;
  filter.connect(compressor).connect(master).connect(c.destination);

  let t = c.currentTime + 0.02;
  for (let round = 0; round < 2; round++) {
    for (const freq of NOTES) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.6, t + 0.008);
      gain.gain.setValueAtTime(0.6, t + BEEP - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + BEEP);
      osc.connect(gain).connect(filter);
      osc.start(t);
      osc.stop(t + BEEP + 0.01);
      t += BEEP + GAP;
    }
    t += PAUSE;
  }
  leaveBeepSessionAfter((t - c.currentTime) * 1000 + 300);
}
