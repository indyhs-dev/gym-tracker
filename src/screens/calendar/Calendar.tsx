import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronIcon } from '../../components/Icons';
import ScreenHeader from '../../components/ScreenHeader';
import { useScans } from '../../db/bodyScans';
import { db } from '../../db/db';
import { finishedSessions } from '../../db/sessions';
import { useSettings } from '../../db/settings';
import type { PlannedBreak, Session } from '../../db/types';
import { blockStatus, breakOn, currentAndUpcomingBreaks, daysBetween, suggestedBreak } from '../../lib/block';
import { dateMs, scanDueDate } from '../../lib/bodyScan';
import { inDays, monthWeeks, sessionsByDate, splitLetter } from '../../lib/calendar';
import { plural } from '../../lib/format';
import { formatDate, toDateInput } from '../../lib/time';
import BreakSheet from './BreakSheet';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Editing = { brk: PlannedBreak } | { start: string } | null;

/** Month calendar: which split was trained each day, planned breaks, and the next body scan. */
export default function Calendar() {
  const navigate = useNavigate();
  const settings = useSettings();
  const scans = useScans();
  const finished = useLiveQuery(() => finishedSessions(), []);
  const templates = useLiveQuery(() => db.templates.orderBy('order').toArray(), []);
  const now = Date.now();
  const today = toDateInput(now);
  const [month, setMonth] = useState(() => {
    const d = new Date(now);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [editing, setEditing] = useState<Editing>(null);
  const touchX = useRef<number | null>(null);

  const block = settings?.block;
  const breaks = block?.breaks ?? [];
  const byDate = finished ? sessionsByDate(finished) : new Map<string, Session[]>();
  const status = block ? blockStatus(block, now) : null;
  const suggested = block ? suggestedBreak(block, now) : null;
  const scanDue = scans ? scanDueDate(scans) : null;
  const scanClash = scanDue ? breakOn(breaks, scanDue) : null;
  const scanDates = new Set(scans?.map((s) => s.date) ?? []);
  const coming = currentAndUpcomingBreaks(breaks, today);

  const weeks = monthWeeks(month.y, month.m);
  const monthKey = `${month.y}-${String(month.m + 1).padStart(2, '0')}`;
  const monthSessions = [...byDate.entries()].filter(([d]) => d.startsWith(monthKey)).reduce((n, [, l]) => n + l.length, 0);
  const monthName = new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const shift = (by: number) =>
    setMonth(({ y, m }) => {
      const d = new Date(y, m + by, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  function tapDay(day: string) {
    const sessions = byDate.get(day);
    const brk = breakOn(breaks, day);
    if (sessions?.length) navigate(`/history/${sessions[0].id}`);
    else if (brk) setEditing({ brk });
    else if (day >= today) setEditing({ start: day });
  }

  return (
    <>
      <ScreenHeader title="Calendar" back="/" backLabel="Today" />

      <div className="cal-nav">
        <button type="button" className="cal-arrow" aria-label="Previous month" onClick={() => shift(-1)}>
          ‹
        </button>
        <span className="cal-month">
          <span className="cal-month-name">{monthName}</span>
          <span className="row-meta">{plural(monthSessions, 'session')}</span>
        </span>
        <button type="button" className="cal-arrow" aria-label="Next month" onClick={() => shift(1)}>
          ›
        </button>
      </div>

      <div
        className="card cal-card"
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 50) shift(dx < 0 ? 1 : -1);
        }}
      >
        <div className="cal-grid cal-head" aria-hidden="true">
          {DAY_LETTERS.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="cal-grid">
            {week.map((day) => {
              const sessions = byDate.get(day) ?? [];
              const brk = breakOn(breaks, day);
              const isSuggested = suggested !== null && day >= suggested.start && day <= suggested.end;
              const isScanDue = day === scanDue;
              const classes = [
                'cal-day',
                !day.startsWith(monthKey) && 'is-other',
                day === today && 'is-today',
                day < today && 'is-past',
                sessions.length > 0 && 'is-trained',
                brk && 'is-break',
                (brk ? brk.start === day : isSuggested && suggested.start === day) || ((brk || isSuggested) && day === week[0])
                  ? 'is-range-start'
                  : '',
                (brk ? brk.end === day : isSuggested && suggested.end === day) || ((brk || isSuggested) && day === week[6])
                  ? 'is-range-end'
                  : '',
                !brk && isSuggested && 'is-suggested',
              ]
                .filter(Boolean)
                .join(' ');
              const label = [
                formatDate(dateMs(day)),
                day === today && 'today',
                ...sessions.map((s) => s.templateName ?? 'Blank workout'),
                brk && brk.name,
                isSuggested && 'suggested break',
                isScanDue && 'body scan due',
                scanDates.has(day) && 'body scan',
              ]
                .filter(Boolean)
                .join(', ');
              return (
                <button key={day} type="button" className={classes} aria-label={label} onClick={() => tapDay(day)}>
                  <span className="cal-num">{Number(day.slice(8))}</span>
                  <span className="cal-split">{sessions.map((s) => splitLetter(s.templateName)).join('')}</span>
                  {(isScanDue || scanDates.has(day)) && <span className={isScanDue ? 'cal-scan is-due' : 'cal-scan'} />}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="cal-legend" aria-label="Key">
        {templates?.map((t) => (
          <li key={t.id}>
            <span className="cal-key-split">{splitLetter(t.name)}</span>
            {t.name}
          </li>
        ))}
        <li>
          <span className="cal-key-break" />
          Break
        </li>
        {suggested && (
          <li>
            <span className="cal-key-suggested" />
            Suggested break
          </li>
        )}
        <li>
          <span className="cal-key-scan" />
          Body scan
        </li>
      </ul>

      <h2 className="card-title cal-section">Coming up</h2>
      <ul className="list">
        {scanDue && (
          <li className="list-row cal-row">
            <span className="cal-row-mark cal-key-scan" />
            <span className="row-text">
              <span className="row-title">Body scan {scanDue < today ? 'was due' : 'due'}</span>
              <span className={scanClash ? 'row-meta cal-clash' : 'row-meta'}>
                {formatDate(dateMs(scanDue))}
                {scanDue >= today && ` · ${inDays(daysBetween(today, scanDue))}`}
                {scanClash && ` · during ${scanClash.name}`}
              </span>
            </span>
          </li>
        )}
        {coming.map((b) => (
          <li key={b.id}>
            <button type="button" className="list-row cal-row" onClick={() => setEditing({ brk: b })}>
              <span className="cal-row-mark cal-key-break" />
              <span className="row-text">
                <span className="row-title">{b.name}</span>
                <span className="row-meta">
                  {formatDate(dateMs(b.start))} – {formatDate(dateMs(b.end))} ·{' '}
                  {b.start <= today ? 'now' : inDays(daysBetween(today, b.start))}
                </span>
              </span>
              <ChevronIcon />
            </button>
          </li>
        ))}
        {suggested && (
          <li>
            <button type="button" className="list-row cal-row" onClick={() => setEditing({ start: suggested.start })}>
              <span className="cal-row-mark cal-key-suggested" />
              <span className="row-text">
                <span className="row-title">Suggested break week</span>
                <span className={status?.weekOffDue ? 'row-meta cal-clash' : 'row-meta'}>
                  {status?.weekOffDue ? `Past week ${block!.weekOffAfter} · ` : `After week ${block!.weekOffAfter} · `}
                  {formatDate(dateMs(suggested.start))} – {formatDate(dateMs(suggested.end))}
                </span>
              </span>
              <span className="cal-plan">Plan</span>
            </button>
          </li>
        )}
      </ul>

      <button type="button" className="btn btn-primary btn-block cal-plan-button" onClick={() => setEditing({ start: '' })}>
        Plan a break
      </button>
      <p className="form-note">Tap a day to plan a break from it. A new block starts the day after a break.</p>

      <Link className="card card-link cal-block-link" to="/settings/block">
        <span className="row-text">
          <span className="row-title">Training block</span>
          <span className="row-meta">
            {status
              ? status.week === 0
                ? `Starts in ${plural(status.startsIn, 'day')}`
                : `Week ${status.week} · week off after week ${block!.weekOffAfter}`
              : 'Not tracking'}
          </span>
        </span>
        <ChevronIcon />
      </Link>

      {editing && (
        <BreakSheet
          key={'brk' in editing ? editing.brk.id : editing.start}
          brk={'brk' in editing ? editing.brk : undefined}
          start={'start' in editing ? editing.start : undefined}
          tracking={!!block?.startDate}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
