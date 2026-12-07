import { useState } from 'react';
import Sheet from '../../components/Sheet';
import { getSettings, updateSettings } from '../../db/settings';
import type { PlannedBreak } from '../../db/types';
import { addDaysYmd, daysBetween } from '../../lib/block';
import { dateMs } from '../../lib/bodyScan';
import { plural } from '../../lib/format';
import { newId } from '../../lib/ids';
import { formatDate } from '../../lib/time';

const NAMES = ['Break week', 'Holiday'];

interface Props {
  /** The break to edit; omit to plan a new one. */
  brk?: PlannedBreak;
  /** First day for a new break. */
  start?: string;
  /** Whether the training block is tracked (to say when the next block starts). */
  tracking: boolean;
  onClose: () => void;
}

/** Plan, edit or delete a break. Any break ends the block; the next one starts the day after. */
export default function BreakSheet({ brk, start, tracking, onClose }: Props) {
  const first = brk?.start ?? start ?? '';
  const [name, setName] = useState(brk?.name ?? 'Break week');
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(brk?.end ?? (first ? addDaysYmd(first, 6) : ''));
  const [error, setError] = useState<string | null>(null);

  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && to >= from;
  const days = valid ? daysBetween(from, to) + 1 : 0;

  function changeFrom(value: string) {
    // Keep the length when moving the start.
    if (value && valid) setTo(addDaysYmd(value, days - 1));
    else if (value && !to) setTo(addDaysYmd(value, 6));
    setFrom(value);
  }

  async function save() {
    if (!valid) return setError(to < from ? 'The last day is before the first.' : 'Choose the first and last day.');
    const { block } = await getSettings();
    const others = block.breaks.filter((b) => b.id !== brk?.id);
    const clash = others.find((b) => b.start <= to && from <= b.end);
    if (clash) return setError(`That overlaps ${clash.name} (${formatDate(dateMs(clash.start))} – ${formatDate(dateMs(clash.end))}).`);
    const saved: PlannedBreak = { id: brk?.id ?? newId(), start: from, end: to, name: name.trim() || 'Break' };
    await updateSettings({ block: { ...block, breaks: [...others, saved] } });
    onClose();
  }

  async function remove() {
    const { block } = await getSettings();
    await updateSettings({ block: { ...block, breaks: block.breaks.filter((b) => b.id !== brk?.id) } });
    onClose();
  }

  return (
    <Sheet title={brk ? 'Edit break' : 'Plan a break'} onClose={onClose}>
      <label className="field">
        <span className="field-label">Name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Break week" />
        <span className="break-names">
          {NAMES.map((n) => (
            <button key={n} type="button" className="chip-button" aria-pressed={name === n} onClick={() => setName(n)}>
              {n}
            </button>
          ))}
        </span>
      </label>

      <div className="time-grid">
        <label className="field">
          <span className="field-label">First day off</span>
          <input className="input" type="date" value={from} onChange={(e) => changeFrom(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Last day off</span>
          <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>

      {valid && (
        <p className="muted break-summary">
          {plural(days, 'day')} off, {formatDate(dateMs(from))} – {formatDate(dateMs(to))}.
          {tracking && ` Week 1 of a new block starts ${formatDate(dateMs(addDaysYmd(to, 1)))}.`}
        </p>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <button type="button" className="btn btn-primary btn-block" onClick={save}>
        {brk ? 'Save' : 'Plan break'}
      </button>
      {brk && (
        <button type="button" className="btn btn-block btn-quiet break-delete" onClick={remove}>
          Delete break
        </button>
      )}
    </Sheet>
  );
}
