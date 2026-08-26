import type { AttentionItem } from '../../shared/types/core.js';
import { formatRelative } from '../lib/format.js';
import { EmptyState, StatusDot } from './primitives.js';

/**
 * Problems, above everything else on the screen.
 *
 * The list is an `aria-live` region so a newly raised condition is announced
 * without the operator re-reading the page.
 */
export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) {
    return (
      <EmptyState>
        <StatusDot tone="ok" label="No attention items" />
        No active attention items.
      </EmptyState>
    );
  }

  return (
    <ul className="attention" aria-live="polite" aria-relevant="additions removals">
      {items.map((item) => (
        <li key={item.id} className={`attention__item attention__item--${item.severity}`}>
          <StatusDot
            tone={item.severity === 'critical' ? 'crit' : 'warn'}
            label={`${item.severity} severity`}
          />
          <span className="attention__title">{item.title}</span>
          <time className="attention__since" dateTime={item.since}>
            {formatRelative(item.since)}
          </time>
          <p className="attention__detail">{item.detail}</p>
        </li>
      ))}
    </ul>
  );
}
