import { useMemo, useState } from 'react';

import type { ActivityEvent, BraniacState } from '../../shared/types/core.js';
import { EmptyState, Panel, StatusDot } from '../components/primitives.js';
import { formatClockTime, formatRelative } from '../lib/format.js';

/**
 * Activity: the bounded record of real state transitions.
 *
 * Every row is something that changed — a repository going dirty, an adapter
 * dropping out, a threshold being crossed. Sampling ticks never appear here.
 */

const TONE = { info: 'idle', warning: 'warn', critical: 'crit' } as const;

type Filter = 'all' | 'projects' | 'system' | 'alerts';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'projects', label: 'Projects' },
  { id: 'system', label: 'System' },
  { id: 'alerts', label: 'Alerts' },
];

function matches(event: ActivityEvent, filter: Filter): boolean {
  switch (filter) {
    case 'projects':
      return event.kind.startsWith('project.');
    case 'system':
      return event.kind.startsWith('runtime.') || event.kind.startsWith('adapter.') || event.kind.startsWith('stream.');
    case 'alerts':
      return event.severity !== 'info';
    default:
      return true;
  }
}

/** Resolve a project id back to its repository name for display. */
function sourceLabel(event: ActivityEvent, state: BraniacState): string {
  const project = state.projects.find(
    (candidate) => candidate.repository.projectId === event.source,
  );
  if (project !== undefined) return project.repository.name;
  return event.source;
}

export function Activity({ state }: { state: BraniacState }) {
  const [filter, setFilter] = useState<Filter>('all');
  const events = useMemo(
    () => state.activity.filter((event) => matches(event, filter)),
    [state.activity, filter],
  );

  return (
    <Panel
      title="Activity"
      meta={`${state.activity.length} retained${
        filter === 'all' ? '' : ` · ${events.length} shown`
      }`}
    >
      <div className="filters" role="group" aria-label="Filter activity">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="filters__button"
            aria-pressed={filter === entry.id}
            onClick={() => setFilter(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <EmptyState>
          {state.activity.length === 0
            ? 'No recorded events yet.'
            : 'No events match this filter.'}
        </EmptyState>
      ) : (
        <ul className="activity activity--full">
          {events.map((event) => (
            <li key={event.id} className="activity__row activity__row--wide">
              <time className="activity__time" dateTime={event.at} title={formatRelative(event.at)}>
                {formatClockTime(event.at)}
              </time>
              <StatusDot tone={TONE[event.severity]} label={`${event.severity} event`} />
              <span className="activity__source">{sourceLabel(event, state)}</span>
              <span className="activity__title">{event.title}</span>
              {event.detail !== null && <span className="activity__detail">{event.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
