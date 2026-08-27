import { createHash } from 'node:crypto';

import {
  EVENT_SCHEMA_VERSION,
  decodeBraniacEvent,
  eventToLegacyActivity,
  normalizeEventPayload,
  type BraniacEventEnvelope,
  type EventCategory,
  type EventSemantics,
  type EventSeverity,
  type EventSource,
  type EventTarget,
} from '../../shared/event-contract.js';
import type { ActivityEvent } from '../../shared/types/core.js';
import { RingBuffer } from '../state/history.js';

export interface ActivityInput {
  type: string;
  category: EventCategory;
  severity: EventSeverity | null;
  source: EventSource;
  target: EventTarget | null;
  payload: Record<string, unknown>;
  semantics?: EventSemantics;
  /** Resulting semantic state for duplicate suppression. */
  dedupeKey?: string | null;
  /** Internal transition stream whose last result controls suppression. */
  dedupeGroup?: string | null;
  at?: number;
}

/** Bounded, in-memory transition log backed by the versioned event envelope. */
export class ActivityLog {
  private readonly buffer: RingBuffer<BraniacEventEnvelope>;
  private readonly dedupeLimit: number;
  private readonly lastDedupeByGroup = new Map<string, string>();
  private sequence = 0;

  constructor(limit: number) {
    this.buffer = new RingBuffer<BraniacEventEnvelope>(limit);
    this.dedupeLimit = Math.max(1, limit * 2);
  }

  record(input: ActivityInput): BraniacEventEnvelope | null {
    const semantics = input.semantics ?? 'transition';
    // Samples belong in state frames. Retaining them requires a later accepted scope.
    if (semantics === 'sample') return null;

    const dedupeKey = this.buildDedupeKey(input);
    let dedupeGroup: string | null = null;
    if (dedupeKey !== null) {
      dedupeGroup = hashIdentity(input.dedupeGroup ?? this.defaultDedupeGroup(input));
      if (this.lastDedupeByGroup.get(dedupeGroup) === dedupeKey) return null;
    }

    this.sequence += 1;
    const at = input.at ?? Date.now();
    const event: BraniacEventEnvelope = {
      schemaVersion: EVENT_SCHEMA_VERSION,
      id: `${at.toString(36)}-${this.sequence.toString(36)}`,
      type: input.type,
      category: input.category,
      occurredAt: new Date(at).toISOString(),
      source: input.source,
      target: input.target,
      severity: input.severity,
      semantics,
      dedupeKey,
      payload: normalizeEventPayload(input.payload),
    };

    const decoded = decodeBraniacEvent(event);
    if (!decoded.ok) throw new Error(`Invalid internal event: ${decoded.message}`);
    if (dedupeKey !== null && dedupeGroup !== null) this.rememberDedupe(dedupeGroup, dedupeKey);
    this.buffer.push(decoded.value);
    return decoded.value;
  }

  /** Newest first. */
  list(limit = this.buffer.capacity): BraniacEventEnvelope[] {
    return this.buffer.latest(limit);
  }

  /** State-contract 1.0.0 compatibility view, derived from the same envelope. */
  listLegacy(limit = this.buffer.capacity): ActivityEvent[] {
    return this.list(limit).map(eventToLegacyActivity);
  }

  get size(): number {
    return this.buffer.length;
  }

  get dedupeSize(): number {
    return this.lastDedupeByGroup.size;
  }

  private buildDedupeKey(input: ActivityInput): string | null {
    if (input.dedupeKey === undefined || input.dedupeKey === null) return null;
    return hashIdentity([
      EVENT_SCHEMA_VERSION,
      input.type,
      `${input.source.adapterId}:${input.source.origin}`,
      input.target === null ? 'none' : `${input.target.kind}:${input.target.id}`,
      input.dedupeKey,
    ].join('|'));
  }

  private defaultDedupeGroup(input: ActivityInput): string {
    return [
      EVENT_SCHEMA_VERSION,
      input.type,
      input.source.adapterId,
      input.target === null ? 'none' : `${input.target.kind}:${input.target.id}`,
    ].join('|');
  }

  private rememberDedupe(group: string, key: string): void {
    // Refresh insertion order so eviction is bounded LRU rather than permanent growth.
    this.lastDedupeByGroup.delete(group);
    this.lastDedupeByGroup.set(group, key);
    while (this.lastDedupeByGroup.size > this.dedupeLimit) {
      const oldest = this.lastDedupeByGroup.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.lastDedupeByGroup.delete(oldest);
    }
  }
}

function hashIdentity(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
