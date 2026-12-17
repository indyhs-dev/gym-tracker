import { CheckIcon } from '../../components/Icons';
import { addRestTime, restClock, stopRest, type RestTimer } from '../../lib/restTimer';
import { formatClock } from '../../lib/time';
import { useNow } from '../../lib/useNow';

interface Props {
  timer: RestTimer;
  /** What's up next, e.g. "Set 2 next" or "Pull-up next". */
  next: string | null;
}

/**
 * The rest timer, pinned to the bottom of a live workout. It counts down to
 * the lower end of the rest guidance, with a thin accent line on top
 * running out. At zero it turns
 * green: "Ready", with how long you've rested counting up. One clock only.
 * No sound: the "Rest's up" notification (rest alerts) is the only alert, so
 * the app never touches audio and never stops your music.
 */
export default function RestBar({ timer, next }: Props) {
  const now = useNow(250);
  const { ready, remaining, elapsed, left } = restClock(timer, now);

  const label = `Rest${next ? ` · ${next}` : ''}`;

  return (
    <div className={ready ? 'rest-bar is-ready' : 'rest-bar'}>
      <span className="rest-bar-line">
        <span style={{ transform: `scaleX(${ready ? 1 : left})` }} />
      </span>
      <div className="rest-bar-inner">
        <div className="rest-bar-text">
          <span className="rest-bar-label">{ready ? `Rested ${formatClock(elapsed)} · go when ready` : label}</span>
          {ready ? (
            <span className="rest-bar-clock" aria-live="polite">
              <CheckIcon size={26} />
              Ready
            </span>
          ) : (
            <span className="rest-bar-clock" role="timer" aria-label="Rest left">
              {formatClock(remaining + 999)}
            </span>
          )}
        </div>
        {ready ? (
          <button type="button" className="rest-bar-button" onClick={stopRest}>
            Dismiss
          </button>
        ) : (
          <>
            <button
              type="button"
              className="rest-bar-button"
              onClick={() => addRestTime(30)}
            >
              +30 s
            </button>
            <button type="button" className="rest-bar-button" onClick={stopRest}>
              Skip
            </button>
          </>
        )}
      </div>
    </div>
  );
}
