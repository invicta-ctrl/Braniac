import type { ActivityEvent } from '../../shared/types/core.js';
import { formatClockTime } from '../lib/format.js';
import { EmptyState, StatusDot } from './primitives.js';

const TONE = { info: 'idle', warning: 'warn', critical: 'crit' } as const;

/** Bounded, newest-first list of real state transitions. */
export function ActivityList({ events, limit = 12 }: { events: ActivityEvent[]; limit?: number }) {
  if (events.length === 0) {
    return <EmptyState>No recorded events yet.</EmptyState>;
  }

  return (
    <ul className="activity">
      {events.slice(0, limit).map((event) => (
        <li key={event.id} className="activity__row">
          <time className="activity__time" dateTime={event.at}>
            {formatClockTime(event.at)}
          </time>
          <StatusDot tone={TONE[event.severity]} label={`${event.severity} event`} />
          <span className="activity__title">{event.title}</span>
          {event.detail !== null && <span className="activity__detail">{event.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
