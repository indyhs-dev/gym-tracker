import type { Session } from '../db/types';
import { addDaysYmd } from './block';
import { toDateInput } from './time';

/** "L" for Legs, "C" for Chest & Back, "S" for Shoulders & Arms; "•" for a blank workout. */
export function splitLetter(templateName: string | null): string {
  const first = templateName?.trim().match(/[\p{L}\p{N}]/u)?.[0];
  return first ? first.toUpperCase() : '•';
}

/** Finished sessions grouped by local date ("YYYY-MM-DD"), earliest first within a day. */
export function sessionsByDate(sessions: Session[]): Map<string, Session[]> {
  const map = new Map<string, Session[]>();
  for (const s of sessions) {
    if (s.status !== 'finished') continue;
    const key = toDateInput(s.startedAt);
    const list = map.get(key);
    if (list) list.push(s);
    else map.set(key, [s]);
  }
  for (const list of map.values()) list.sort((a, b) => a.startedAt - b.startedAt);
  return map;
}

/** Monday-to-Sunday weeks covering a month (`month` 0–11), as "YYYY-MM-DD". */
export function monthWeeks(year: number, month: number): string[][] {
  const first = toDateInput(new Date(year, month, 1, 12).getTime());
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rows = Math.ceil((lead + daysInMonth) / 7);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: 7 }, (_, c) => addDaysYmd(first, r * 7 + c - lead)));
}

/** "today", "tomorrow", "in 5 days", "in 3 weeks". */
export function inDays(n: number): string {
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 14) return `in ${n} days`;
  return `in ${Math.round(n / 7)} weeks`;
}
