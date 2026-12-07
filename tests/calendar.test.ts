import { describe, expect, it } from 'vitest';
import type { PlannedBreak, Session } from '../src/db/types';
import { blockStatus, breakOn, currentBlockStart, suggestedBreak, upcomingBreak } from '../src/lib/block';
import { monthWeeks, sessionsByDate, splitLetter } from '../src/lib/calendar';

const at = (y: number, mo: number, d: number, h = 12) => new Date(y, mo - 1, d, h).getTime();
const brk = (start: string, end: string, name = 'Break week'): PlannedBreak => ({ id: start, start, end, name });
const block = (startDate: string | null, breaks: PlannedBreak[] = [], weekOffAfter = 12) => ({ startDate, weekOffAfter, breaks });

describe('planned breaks', () => {
  const breakWeek = brk('2026-12-28', '2027-01-03');
  const cruise = brk('2027-02-10', '2027-02-17', 'Cruise');

  it('finds the break a day falls in, and the next one', () => {
    expect(breakOn([breakWeek, cruise], '2026-12-27')).toBeNull();
    expect(breakOn([breakWeek, cruise], '2026-12-28')).toBe(breakWeek);
    expect(breakOn([breakWeek, cruise], '2027-01-03')).toBe(breakWeek);
    expect(upcomingBreak([cruise, breakWeek], '2026-12-07')).toEqual({ brk: breakWeek, inDays: 21 });
    expect(upcomingBreak([cruise, breakWeek], '2026-12-28')).toEqual({ brk: cruise, inDays: 44 });
    expect(upcomingBreak([cruise, breakWeek], '2027-02-10')).toBeNull();
  });

  it('starts a new block the day after a break ends (break weeks and holidays alike)', () => {
    const b = block('2026-11-02', [breakWeek, cruise]);
    expect(currentBlockStart(b, '2027-01-03')).toBe('2026-11-02');
    expect(currentBlockStart(b, '2027-01-04')).toBe('2027-01-04');
    expect(currentBlockStart(b, '2027-02-18')).toBe('2027-02-18');
    expect(blockStatus(b, at(2027, 1, 4))).toMatchObject({ week: 1, breakIn: true, onBreak: null });
    expect(blockStatus(b, at(2027, 2, 9))).toMatchObject({ week: 6 });
    expect(blockStatus(b, at(2027, 2, 12))).toMatchObject({ week: 6, onBreak: cruise });
    expect(blockStatus(b, at(2027, 2, 18))).toMatchObject({ week: 1, breakIn: true });
  });

  it('ignores breaks from before the block started', () => {
    expect(currentBlockStart(block('2027-01-10', [breakWeek]), '2027-01-20')).toBe('2027-01-10');
  });

  it('only nags about a week off when none is planned', () => {
    expect(blockStatus(block('2026-01-05'), at(2026, 3, 30))).toMatchObject({ week: 13, weekOffDue: true });
    expect(blockStatus(block('2026-01-05', [brk('2026-04-06', '2026-04-12')]), at(2026, 3, 30))).toMatchObject({
      week: 13,
      weekOffDue: false,
    });
  });

  it('suggests the week after week N, or next Monday once overdue', () => {
    expect(suggestedBreak(block('2026-11-02'), at(2026, 12, 7))).toEqual({ start: '2027-01-25', end: '2027-01-31' });
    expect(suggestedBreak(block('2026-11-02', [], 4), at(2026, 12, 9))).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(suggestedBreak(block('2026-11-02', [breakWeek]), at(2026, 12, 7))).toBeNull();
    expect(suggestedBreak(block(null), at(2026, 12, 7))).toBeNull();
  });
});

describe('calendar helpers', () => {
  it('letters each split by its first letter', () => {
    expect(splitLetter('Legs')).toBe('L');
    expect(splitLetter('Chest & Back')).toBe('C');
    expect(splitLetter('shoulders & arms')).toBe('S');
    expect(splitLetter(null)).toBe('•');
  });

  it('groups finished sessions by local day', () => {
    const s = (id: string, startedAt: number, status: Session['status'] = 'finished') => ({ id, startedAt, status }) as Session;
    const map = sessionsByDate([s('b', at(2026, 12, 7, 18)), s('a', at(2026, 12, 7, 7)), s('c', at(2026, 12, 8), 'active')]);
    expect(map.get('2026-12-07')?.map((x) => x.id)).toEqual(['a', 'b']);
    expect(map.has('2026-12-08')).toBe(false);
  });

  it('lays a month out Monday to Sunday', () => {
    const dec = monthWeeks(2026, 11);
    expect(dec[0][0]).toBe('2026-11-30');
    expect(dec[0][1]).toBe('2026-12-01');
    expect(dec.at(-1)!.at(-1)).toBe('2027-01-03');
    expect(dec).toHaveLength(5);
    expect(monthWeeks(2027, 1)).toHaveLength(4); // Feb 2027 starts on a Monday
  });
});
