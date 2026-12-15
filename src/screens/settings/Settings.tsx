import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import ScreenHeader from '../../components/ScreenHeader';
import Toggle from '../../components/Toggle';
import { db } from '../../db/db';
import { updateSettings, useSettings } from '../../db/settings';
import { plural } from '../../lib/format';
import { blockStatus } from '../../lib/block';
import { formatDate } from '../../lib/time';
import { useRestAlerts, type AlertsState } from '../../lib/push';
import { beepInSilentMode, canBeepInSilentMode, playReadySound, setBeepInSilentMode, unlockSound } from '../../lib/sound';

export default function Settings() {
  const exerciseCount = useLiveQuery(() => db.exercises.count(), []);
  const templateCount = useLiveQuery(() => db.templates.count(), []);
  const settings = useSettings();

  return (
    <>
      <ScreenHeader title="Settings" back="/" backLabel="Gym" />
      <ul className="list">
        <li>
          <Link className="list-row" to="/settings/templates">
            <span className="row-text">
              <span className="row-title">Templates</span>
              <span className="row-meta">{templateCount === undefined ? '…' : plural(templateCount, 'template')}</span>
            </span>
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
        <li>
          <Link className="list-row" to="/settings/exercises">
            <span className="row-text">
              <span className="row-title">Exercises</span>
              <span className="row-meta">{exerciseCount ?? '…'} in library</span>
            </span>
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
        <li>
          <Link className="list-row" to="/settings/rest">
            <span className="row-text">
              <span className="row-title">Rest guidance</span>
              <span className="row-meta">Shown on each exercise during a workout</span>
            </span>
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
        <li>
          <Link className="list-row" to="/settings/block">
            <span className="row-text">
              <span className="row-title">Training block</span>
              <span className="row-meta">{blockMeta(settings?.block)}</span>
            </span>
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
        <li>
          <Link className="list-row" to="/settings/backup">
            <span className="row-text">
              <span className="row-title">Backup &amp; export</span>
              <span className="row-meta">
                {settings?.lastBackupAt ? `Last backup ${formatDate(settings.lastBackupAt)}` : 'No backup saved yet'}
              </span>
            </span>
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
      </ul>
      {settings && (
        <section className="field settings-group">
          <span className="field-label">Workout</span>
          <ul className="list">
            <li>
              <Toggle
                label="Show alternatives"
                hint="Quick-swap buttons under an exercise that has alternatives. Add them in Templates → a template → an exercise."
                checked={settings.showAlternates}
                onChange={(showAlternates) => void updateSettings({ showAlternates })}
              />
            </li>
          </ul>
        </section>
      )}
      <RestTimerSettings />
    </>
  );
}

const ALERT_HINTS: Record<AlertsState, string> = {
  unconfigured: '',
  unsupported: 'This browser can’t show notifications',
  install: 'Open Gym Log from its Home Screen icon to turn these on',
  blocked: 'Notifications are off for Gym Log. Turn them on in iPhone Settings → Notifications → Gym Log',
  off: 'A notification when your rest is up, even with the phone locked or music playing',
  on: 'A notification when your rest is up, even with the phone locked or music playing',
};

/** The rest sound, and rest alerts (push notifications). */
function RestTimerSettings() {
  const alerts = useRestAlerts();
  const [testSent, setTestSent] = useState(false);
  const [loud, setLoud] = useState(beepInSilentMode);
  const canToggle = alerts.state === 'on' || alerts.state === 'off';

  return (
    <section className="field settings-group">
      <span className="field-label">Rest timer</span>
      <ul className="list">
        <li>
          <button
            type="button"
            className="list-row"
            onClick={() => {
              unlockSound();
              playReadySound();
            }}
          >
            <span className="row-text">
              <span className="row-title">Test rest sound</span>
              <span className="row-meta">Plays the beep for when your rest is up</span>
            </span>
          </button>
        </li>
        {canBeepInSilentMode() && (
          <li>
            <Toggle
              label="Beep in silent mode"
              hint="Beeps with the silent switch on, while the app is open. iOS pauses your music for the beep; it may not start again by itself. With silent mode off, the beep plays over music without this."
              checked={loud}
              onChange={(on) => {
                setBeepInSilentMode(on);
                setLoud(on);
              }}
            />
          </li>
        )}
        {alerts.state !== 'unconfigured' && (
          <li>
            {canToggle ? (
              <Toggle
                label="Rest alerts"
                hint={ALERT_HINTS[alerts.state]}
                checked={alerts.state === 'on'}
                onChange={(on) => {
                  if (alerts.busy) return;
                  setTestSent(false);
                  void (on ? alerts.turnOn() : alerts.turnOff());
                }}
              />
            ) : (
              <div className="list-row">
                <span className="row-text">
                  <span className="row-title">Rest alerts</span>
                  <span className="row-meta">{ALERT_HINTS[alerts.state]}</span>
                </span>
              </div>
            )}
          </li>
        )}
        {alerts.state === 'on' && (
          <li>
            <button
              type="button"
              className="list-row"
              onClick={() => {
                alerts.test();
                setTestSent(true);
              }}
            >
              <span className="row-text">
                <span className="row-title">Send test alert</span>
                <span className="row-meta">
                  {testSent ? 'Coming in 10 seconds: lock your phone now' : 'Arrives in 10 seconds, so you can lock the phone and check'}
                </span>
              </span>
            </button>
          </li>
        )}
      </ul>
      {alerts.error && <p className="form-error">{alerts.error}</p>}
    </section>
  );
}

function blockMeta(block: Parameters<typeof blockStatus>[0] | undefined): string {
  const status = block ? blockStatus(block, Date.now()) : null;
  if (!status) return 'Not tracking';
  if (status.week === 0) return `Starts in ${status.startsIn} ${status.startsIn === 1 ? 'day' : 'days'}`;
  return `Week ${status.week}${status.breakIn ? ' · break-in' : ''}`;
}
