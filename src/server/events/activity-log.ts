import type { ActivityEvent, ActivitySeverity } from '../../shared/types/core.js';
import { RingBuffer } from '../state/history.js';

export interface ActivityInput {
  kind: string;
  severity: ActivitySeverity;
  title: string;
  detail?: string | null;
  source?: string;
  at?: number;
}

/**
 * Bounded, in-memory activity log.
 *
 * Retention is deliberately non-persistent for this slice: restarting Braniac
 * starts a new log, which is explicit and avoids introducing storage the alpha
 * does not need. Callers are responsible for only recording real transitions —
 * this class does not deduplicate semantics, it only bounds retention.
 */
export class ActivityLog {
  private readonly buffer: RingBuffer<ActivityEvent>;
  private sequence = 0;

  constructor(limit: number) {
    this.buffer = new RingBuffer<ActivityEvent>(limit);
  }

  record(input: ActivityInput): ActivityEvent {
    this.sequence += 1;
    const at = input.at ?? Date.now();
    const event: ActivityEvent = {
      id: `${at.toString(36)}-${this.sequence.toString(36)}`,
      at: new Date(at).toISOString(),
      kind: input.kind,
      severity: input.severity,
      title: input.title,
      detail: input.detail ?? null,
      source: input.source ?? 'braniac',
    };
    this.buffer.push(event);
    return event;
  }

  /** Newest first. */
  list(limit = this.buffer.capacity): ActivityEvent[] {
    return this.buffer.latest(limit);
  }

  get size(): number {
    return this.buffer.length;
  }
}
