import { useSyncExternalStore } from 'react';
import { cancelRestAlert, scheduleRestAlert } from './push';
import type { RestRange } from './rest';

/**
 * The rest timer for the live workout. Kept in localStorage rather than the
 * database: it's only needed on this phone, during this workout, and it has
 * to survive the app being closed or the phone locking. Time is worked out
 * from `startedAt`, so it stays right while the app is in the background.
 */
export interface RestTimer {
  sessionId: string;
  /** The set whose ✓ started this rest. */
  setId: string;
  startedAt: number;
  /** The rest guidance text, e.g. "3–5 min". */
  text: string;
  range: RestRange;
}

interface State {
  timer: RestTimer | null;
  /** Sets ticked done in the live workout. */
  done: { sessionId: string; setIds: string[] } | null;
}

const KEY = 'gym-log.rest-timer';
const EMPTY: State = { timer: null, done: null };
const listeners = new Set<() => void>();
let state: State = load();

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as State) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function save(next: State) {
  const prev = state;
  state = next;
  syncAlert(prev.timer, next.timer);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage full: the timer still works until the app closes.
  }
  listeners.forEach((l) => l());
}

/** When the rest is up: the countdown reaching zero. */
function readyAt(timer: RestTimer | null): number | null {
  return timer ? timer.startedAt + timer.range.min * 1000 : null;
}

/**
 * Keeps the "Rest's up" push alert in step with the timer: a new rest or
 * +30 s asks for it (replacing the old one), Skip and finishing cancel it.
 */
function syncAlert(prev: RestTimer | null, next: RestTimer | null) {
  const before = readyAt(prev);
  const after = readyAt(next);
  if (before === after) return;
  const delay = after === null ? 0 : after - Date.now();
  if (delay > 0) scheduleRestAlert(delay);
  else if (before !== null) cancelRestAlert();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function ticked(sessionId: string, setId: string): State['done'] {
  const done = state.done?.sessionId === sessionId ? state.done.setIds.filter((id) => id !== setId) : [];
  return { sessionId, setIds: [...done, setId] };
}

/** Ticks the set done and starts resting from now. */
export function startRest(sessionId: string, setId: string, text: string, range: RestRange, now = Date.now()) {
  save({ timer: { sessionId, setId, startedAt: now, text, range }, done: ticked(sessionId, setId) });
}

/** Ticks the set done without a rest timer (logging a past session). */
export function tickSet(sessionId: string, setId: string) {
  save({ ...state, done: ticked(sessionId, setId) });
}

/** Adds time to the rest that's counting down ("+30 s"). */
export function addRestTime(seconds: number) {
  if (!state.timer) return;
  const { range } = state.timer;
  save({ ...state, timer: { ...state.timer, range: { ...range, min: range.min + seconds } } });
}

export interface RestClock {
  /** The lower end of the rest guidance has passed. */
  ready: boolean;
  /** ms left until ready (0 once ready). */
  remaining: number;
  /** ms since the rest started. */
  elapsed: number;
  /** Share of the rest still to go, 1 → 0, for the line that counts down. */
  left: number;
}

/** Where a rest is at: counting down to the lower end of the guidance, then counting up. */
export function restClock(timer: Pick<RestTimer, 'startedAt' | 'range'>, now: number): RestClock {
  const elapsed = Math.max(0, now - timer.startedAt);
  const target = timer.range.min * 1000;
  const remaining = Math.max(0, target - elapsed);
  return { ready: remaining === 0, remaining, elapsed, left: target > 0 ? remaining / target : 0 };
}

/** Hides the timer; ticked sets stay ticked. */
export function stopRest() {
  save({ ...state, timer: null });
}

/** Forgets the timer and ticks, e.g. when the workout is finished or discarded. */
export function clearRest(sessionId: string) {
  if (state.timer?.sessionId === sessionId || state.done?.sessionId === sessionId) save(EMPTY);
}

/** The running rest timer for this session, if any. */
export function useRestTimer(sessionId: string): RestTimer | null {
  const s = useSyncExternalStore(subscribe, () => state);
  return s.timer?.sessionId === sessionId ? s.timer : null;
}

/** Ids of the sets ticked done in this session. */
export function useDoneSets(sessionId: string): string[] {
  const s = useSyncExternalStore(subscribe, () => state);
  return s.done?.sessionId === sessionId ? s.done.setIds : NONE;
}

const NONE: string[] = [];
