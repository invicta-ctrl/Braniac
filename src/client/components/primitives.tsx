import type { ReactNode } from 'react';

import type { FreshnessState, SourceMetadata } from '../../shared/types/core.js';
import { formatRelative } from '../lib/format.js';
import type { Tone } from '../lib/metrics.js';

/** Small shared building blocks. Visual weight is kept low on purpose. */

export function StatusDot({ tone, live = false, label }: { tone: Tone; live?: boolean; label: string }) {
  return (
    <span
      className={`dot dot--${tone}${live ? ' dot--live' : ''}`}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}

export function Panel({
  title,
  meta,
  tone = 'idle',
  padded = false,
  children,
}: {
  title: string;
  meta?: ReactNode;
  tone?: Tone;
  padded?: boolean;
  children: ReactNode;
}) {
  const modifier = tone === 'crit' ? ' panel--critical' : tone === 'warn' ? ' panel--warning' : '';
  return (
    <section className={`panel${modifier}`} aria-label={title}>
      <header className="panel__head">
        <h2 className="panel__title">{title}</h2>
        {meta !== undefined && <span className="panel__meta">{meta}</span>}
      </header>
      <div className={`panel__body${padded ? ' panel__body--pad' : ''}`}>{children}</div>
    </section>
  );
}

const FRESHNESS_TITLE: Record<FreshnessState, string> = {
  live: 'Collected within the current sampling window',
  cached: 'Last known good value, still inside the freshness window',
  stale: 'Older than the freshness window; not live',
  unknown: 'The source is reachable but reported no value',
  offline: 'The source is enabled but currently unreachable',
  disabled: 'Turned off in configuration',
};

export function FreshnessTag({ source }: { source: SourceMetadata }) {
  const detail =
    source.note !== null
      ? `${FRESHNESS_TITLE[source.freshness]} — ${source.note}`
      : FRESHNESS_TITLE[source.freshness];
  return (
    <span className={`tag tag--${source.freshness}`} title={`${source.origin}: ${detail}`}>
      {source.freshness}
      <span className="visually-hidden">
        {' '}
        from {source.origin}, {formatRelative(source.collectedAt)}. {detail}
      </span>
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
