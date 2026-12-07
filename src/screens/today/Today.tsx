import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronIcon } from '../../components/Icons';
import SectionHeader from '../../components/SectionHeader';
import { useScans } from '../../db/bodyScans';
import { db } from '../../db/db';
import { finishedSessions, getActiveSession, loadWeekStats, previousBestsFor, startSession } from '../../db/sessions';
import { useSettings } from '../../db/settings';
import type { PlannedBreak, Session } from '../../db/types';
import { addDaysYmd, blockStatus, breakOn, type BlockStatus, upcomingBreak } from '../../lib/block';
import { dateMs, scanBannerDue, scanDueDate } from '../../lib/bodyScan';
import { inDays, sessionsByDate, splitLetter } from '../../lib/calendar';
import { needsBackupReminder } from '../../lib/export';
import { plural } from '../../lib/format';
import { isWorkingSet } from '../../lib/progress';
import { isNewBest, type TopSet } from '../../lib/progression';
import { lastDoneByTemplate, nextTemplate, weekDays } from '../../lib/rotation';
import { formatDate, formatDuration, formatLongDate, formatTime, isSameDay, toDateInput } from '../../lib/time';
import ScanSheet from '../body/ScanSheet';
import StartSheet from './StartSheet';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function Today() {
  const navigate = useNavigate();
  const active = useLiveQuery(async () => (await getActiveSession()) ?? null, []);
  const finished = useLiveQuery(() => finishedSessions(), []);
  const templates = useLiveQuery(() => db.templates.orderBy('order').toArray(), []);
  const week = useLiveQuery(() => loadWeekStats(Date.now()), []);
  const [starting, setStarting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const scans = useScans();
  const [error, setError] = useState<string | null>(null);
  const last = finished?.[0] ?? null;
  const lastBests = useLiveQuery(
    async () => (last ? previousBestsFor(last.exerciseIds, last) : null),
    [last?.id, last?.updatedAt],
  );
  const lastNewBests = last ? countNewBests(last, lastBests ?? null) : 0;
  const next = templates && finished ? nextTemplate(templates, finished, Date.now()) : null;
  const lastDone = next && finished ? lastDoneByTemplate(finished).get(next.id) : undefined;
  const settings = useSettings();
  const firstSessionAt = useLiveQuery(
    async () =>
      (
        await db.sessions
          .orderBy('startedAt')
          .filter((s) => s.status === 'finished')
          .first()
      )?.startedAt ?? null,
    [],
  );
  /** "Start {name}": straight into the next template, dated today. */
  async function startNext(templateId: string) {
    try {
      const session = await startSession(templateId, Date.now());
      navigate(`/workout/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const block = settings ? blockStatus(settings.block, Date.now()) : null;
  const breaks = settings?.block.breaks ?? [];
  const weekOffAfter = settings?.block.weekOffAfter ?? 0;
  const byDate = finished ? sessionsByDate(finished) : new Map<string, Session[]>();
  const footer = weekFooter(block, breaks, weekOffAfter, Date.now());
  const remind =
    settings !== undefined &&
    firstSessionAt !== undefined &&
    needsBackupReminder(settings.lastBackupAt, firstSessionAt, Date.now());

  // Nothing until the scans have loaded, so the banner doesn't flash.
  const scanDue = scans !== undefined && scanBannerDue(scans, Date.now()) ? scanDueDate(scans) : null;

  return (
    <>
      <SectionHeader />
      <p className="muted intro">{formatLongDate(Date.now())}</p>

      {scanDue && (
        <section className="card scan-banner" aria-label="Body scan">
          <span className="row-text">
            <span className="row-title scan-banner-title">READY FOR BODY SCAN</span>
            <span className="row-meta">
              {scanDue < toDateInput(Date.now()) ? 'Was due' : 'Due'} {formatDate(dateMs(scanDue))}
            </span>
          </span>
          <button type="button" className="btn btn-primary" onClick={() => setScanning(true)}>
            Done
          </button>
        </section>
      )}

      {remind && (
        <Link className="card card-link backup-reminder" to="/settings/backup">
          <span className="row-title">Time to back up</span>
          <span className="row-meta">
            {settings?.lastBackupAt
              ? `Your last backup was ${formatDate(settings.lastBackupAt)}.`
              : 'You haven’t saved a backup yet.'}{' '}
            Your data only lives on this phone. Tap to save one.
          </span>
        </Link>
      )}

      {active === null && templates && finished && (
        <section className="card next-up" aria-label="Next up">
          {next ? (
            <>
              <div className="next-up-text">
                <span className="next-up-label">Next up</span>
                <h2 className="next-up-name">{next.name}</h2>
                <span className="row-meta">
                  {plural(next.slots.length, 'exercise')} · {lastDone ? `last trained ${formatDate(lastDone)}` : 'not done yet'}
                </span>
              </div>
              <button type="button" className="btn btn-primary btn-block btn-tall" onClick={() => startNext(next.id)}>
                Start {next.name}
              </button>
              <button type="button" className="text-button" onClick={() => setStarting(true)}>
                Choose a different workout
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary btn-block btn-tall" onClick={() => setStarting(true)}>
              Start workout
            </button>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
      {active && (
        <Link className="btn btn-primary btn-hero" to={`/workout/${active.id}`}>
          <span>Resume workout</span>
          <span className="btn-hero-meta">{activeMeta(active)}</span>
        </Link>
      )}

      <Link className={block?.weekOffDue ? 'card card-link week-card is-due' : 'card card-link week-card'} to="/calendar">
        <div className="week-head">
          <span className="row-text week-text">
            <span className="week-title">{blockTitle(block, weekOffAfter)}</span>
            {week && (
              <span className="row-meta">
                {block ? 'This week: ' : ''}
                {plural(week.sessions, 'session')} · {formatDuration(week.totalMs)}
              </span>
            )}
          </span>
          <ChevronIcon />
        </div>
        <ol className="week-days">
          {finished &&
            weekDays(finished, Date.now()).map((d, i) => {
              const ymd = toDateInput(d.day);
              const split = (byDate.get(ymd) ?? []).map((s) => splitLetter(s.templateName)).join('');
              const off = breakOn(breaks, ymd);
              return (
                <li
                  key={d.day}
                  className={['week-day', d.trained && 'is-trained', d.today && 'is-today', off && 'is-break'].filter(Boolean).join(' ')}
                >
                  <span className="week-day-letter" aria-hidden="true">
                    {DAY_LETTERS[i]}
                  </span>
                  <span className="week-day-dot" aria-hidden="true">
                    {split}
                  </span>
                  <span className="visually-hidden">
                    {DAY_NAMES[i]}
                    {d.today ? ', today' : ''}
                    {d.trained ? `, ${(byDate.get(ymd) ?? []).map((s) => s.templateName ?? 'Blank workout').join(', ')}` : ''}
                    {off ? `, ${off.name}` : ''}
                  </span>
                </li>
              );
            })}
        </ol>
        {footer && <p className={block?.weekOffDue ? 'week-foot is-due' : 'week-foot'}>{footer}</p>}
      </Link>

      {last ? (
        <Link className="card card-link last-session-card" to={`/history/${last.id}`}>
          <span className="last-session-text">
            <span className="card-title">Last session</span>
            <span className="last-session-title">
              {last.templateName ?? 'Blank workout'} · {formatDate(last.startedAt)}
            </span>
            <span className="row-meta">
              {lastSessionMeta(last)}
              {lastNewBests > 0 && (
                <>
                  {' · '}
                  <span className="new-bests">{plural(lastNewBests, 'new best')}</span>
                </>
              )}
            </span>
          </span>
          <ChevronIcon />
        </Link>
      ) : (
        finished && (
          <section className="card" aria-label="Last session">
            <h2 className="card-title">Last session</h2>
            <p className="muted">No sessions yet.</p>
          </section>
        )
      )}

      {starting && <StartSheet next={next} onClose={() => setStarting(false)} />}
      {scanning && <ScanSheet onClose={() => setScanning(false)} />}
    </>
  );
}

function activeMeta(s: Session): string {
  const name = s.templateName ?? 'Blank workout';
  return isSameDay(s.startedAt, Date.now())
    ? `${name} · started ${formatTime(s.startedAt)}`
    : `${name} · ${formatDate(s.startedAt)}`;
}

/** "58m · 15 sets" (working sets). The new bests follow it, in orange. */
function lastSessionMeta(s: Session): string {
  const sets = s.exercises.reduce((n, e) => n + e.sets.filter(isWorkingSet).length, 0);
  return [s.endedAt !== null && formatDuration(s.endedAt - s.startedAt), plural(sets, 'set')].filter(Boolean).join(' · ');
}

function countNewBests(s: Session, bests: Map<string, TopSet> | null): number {
  return bests ? s.exercises.filter((e) => isNewBest(e.sets, bests.get(e.exerciseId))).length : 0;
}

/** "Week 6 · Training block", "On break · Cruise", or "This week" when the block isn't tracked. */
function blockTitle(block: BlockStatus | null, weekOffAfter: number) {
  if (block?.onBreak) {
    return (
      <>
        <span className="block-week">On break</span> · {block.onBreak.name}
      </>
    );
  }
  if (!block) return 'This week';
  if (block.week === 0) return `Block starts in ${plural(block.startsIn, 'day')}`;
  const label = block.weekOffDue ? `Past week ${weekOffAfter}` : block.breakIn ? 'Break-in week' : 'Training block';
  return (
    <>
      <span className="block-week">Week {block.week}</span> · {label}
    </>
  );
}

/** One line under the week: back from a break, time for a week off, or the next break. */
function weekFooter(block: BlockStatus | null, breaks: PlannedBreak[], weekOffAfter: number, now: number): string | null {
  const today = toDateInput(now);
  const on = breakOn(breaks, today);
  if (on) return `Back to training ${formatDate(dateMs(addDaysYmd(on.end, 1)))}`;
  if (block?.weekOffDue) return `Past week ${weekOffAfter}: time to take a week off. Tap to plan it.`;
  const next = upcomingBreak(breaks, today);
  if (!next) return null;
  const when = next.inDays <= 1 ? `starts ${inDays(next.inDays)}` : inDays(next.inDays);
  return `${next.brk.name} ${when} · ${formatDate(dateMs(next.brk.start))}`;
}
