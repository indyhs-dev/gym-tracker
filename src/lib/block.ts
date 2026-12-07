import type { PlannedBreak, TrainingBlock } from '../db/types';
import { toDateInput } from './time';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar days from one "YYYY-MM-DD" to another (DST-proof: compares dates, not hours). */
export function daysBetween(from: string, to: string): number {
  const utc = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** "YYYY-MM-DD" plus `days` calendar days. */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return toDateInput(new Date(y, m - 1, d + days, 12).getTime());
}

/** The break that `ymd` falls in, if any. */
export function breakOn(breaks: PlannedBreak[], ymd: string): PlannedBreak | null {
  return breaks.find((b) => b.start <= ymd && ymd <= b.end) ?? null;
}

/** The next break that hasn't started yet, and how many days until it does. */
export function upcomingBreak(breaks: PlannedBreak[], today: string): { brk: PlannedBreak; inDays: number } | null {
  const next = breaks.filter((b) => b.start > today).sort((a, b) => a.start.localeCompare(b.start))[0];
  return next ? { brk: next, inDays: daysBetween(today, next.start) } : null;
}

/** Breaks that end on or after `today`, soonest first. */
export function currentAndUpcomingBreaks(breaks: PlannedBreak[], today: string): PlannedBreak[] {
  return breaks.filter((b) => b.end >= today).sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * First day of the block you're in on `today`: the start date, or the day after
 * the latest break that has finished since then (a break starts a new block).
 */
export function currentBlockStart(block: TrainingBlock, today: string): string | null {
  if (!block.startDate) return null;
  let start = block.startDate;
  for (const b of block.breaks) {
    const after = addDaysYmd(b.end, 1);
    if (b.end >= block.startDate && after <= today && after > start) start = after;
  }
  return start;
}

export interface BlockStatus {
  /** 1 on the start date and the 6 days after it, 2 the week after, and so on. 0 before it starts. */
  week: number;
  /** Weeks 1–2 of a block. */
  breakIn: boolean;
  /** Past the chosen number of weeks with no break planned: time for a week off. */
  weekOffDue: boolean;
  /** Days until the block starts, if the start date is in the future. */
  startsIn: number;
  /** The break you're on today, if any. */
  onBreak: PlannedBreak | null;
}

export function blockStatus(block: TrainingBlock, now: number): BlockStatus | null {
  const today = toDateInput(now);
  const start = currentBlockStart(block, today);
  if (!start) return null;
  const onBreak = breakOn(block.breaks, today);
  const days = daysBetween(start, today);
  if (days < 0) return { week: 0, breakIn: false, weekOffDue: false, startsIn: -days, onBreak };
  const week = Math.floor(days / 7) + 1;
  const planned = onBreak !== null || upcomingBreak(block.breaks, today) !== null;
  return { week, breakIn: week <= 2, weekOffDue: week > block.weekOffAfter && !planned, startsIn: 0, onBreak };
}

/**
 * Where the week off would go with nothing planned: the week after week N of the current
 * block (N = "week off after"), or next Monday if that's already passed. Null while a break
 * is planned or under way, or when the block isn't tracked.
 */
export function suggestedBreak(block: TrainingBlock, now: number): { start: string; end: string } | null {
  const today = toDateInput(now);
  const start = currentBlockStart(block, today);
  if (!start || breakOn(block.breaks, today) || upcomingBreak(block.breaks, today)) return null;
  let from = addDaysYmd(start, block.weekOffAfter * 7);
  if (from <= today) {
    const d = new Date(now);
    from = addDaysYmd(today, 7 - ((d.getDay() + 6) % 7));
  }
  return { start: from, end: addDaysYmd(from, 6) };
}
