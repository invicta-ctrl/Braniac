import { describe, expect, it } from 'vitest';

import {
  EVENT_LIMITS,
  EVENT_SCHEMA_VERSION,
  decodeBraniacEvent,
  eventToLegacyActivity,
  normalizeEventPayload,
  type BraniacEventEnvelope,
} from '../../src/shared/event-contract.js';
import { ActivityLog, type ActivityInput } from '../../src/server/events/activity-log.js';

function envelope(overrides: Partial<BraniacEventEnvelope> = {}): BraniacEventEnvelope {
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: 'event-1',
    type: 'adapter.status_changed',
    category: 'adapter',
    occurredAt: '2026-08-28T00:00:00.000Z',
    source: { adapterId: 'system', origin: 'unit' },
    target: { kind: 'adapter', id: 'system' },
    severity: 'warning',
    semantics: 'transition',
    dedupeKey: 'dedupe-1',
    payload: { title: 'System degraded', detail: 'Probe unavailable.', status: 'degraded' },
    ...overrides,
  };
}

function transition(status: string): ActivityInput {
  return {
    type: 'adapter.status_changed',
    category: 'adapter',
    severity: status === 'healthy' ? 'info' : 'warning',
    source: { adapterId: 'system', origin: 'unit' },
    target: { kind: 'adapter', id: 'system' },
    payload: { title: `System ${status}`, status },
    dedupeKey: `status:${status}`,
    dedupeGroup: 'adapter.status:system',
    at: 1_700_000_000_000,
  };
}

describe('unified event contract', () => {
  it('accepts every semantic field and ignores additive payload fields', () => {
    const result = decodeBraniacEvent(envelope({ payload: { title: 'System degraded', future: true } }));
    expect(result).toEqual({ ok: true, value: envelope({ payload: { title: 'System degraded', future: true } }) });
  });

  it('rejects unsupported versions and malformed semantic fields locally', () => {
    expect(decodeBraniacEvent(envelope({ schemaVersion: '2.0.0' }))).toMatchObject({
      ok: false,
      code: 'unsupported-event-version',
    });
    expect(decodeBraniacEvent(envelope({ type: 'display label' }))).toMatchObject({
      ok: false,
      code: 'malformed-event',
    });
    expect(decodeBraniacEvent(envelope({ occurredAt: 'not-a-time' }))).toMatchObject({ ok: false });
    expect(decodeBraniacEvent(envelope({ category: 'project' }))).toMatchObject({ ok: false });
    expect(
      decodeBraniacEvent(envelope({ payload: { title: 'x', authToken: 'do-not-expose' } })),
    ).toMatchObject({ ok: false });
  });

  it('redacts sensitive keys and applies hard payload and text bounds', () => {
    const redacted = normalizeEventPayload({ title: 'x', authToken: 'do-not-expose' });
    expect(redacted.authToken).toBe('[redacted]');

    const oversized = Object.fromEntries(
      Array.from({ length: EVENT_LIMITS.payloadKeys }, (_, index) => [
        `field${index}`,
        'x'.repeat(EVENT_LIMITS.text),
      ]),
    );
    const bounded = normalizeEventPayload(oversized);
    expect(bounded.truncated).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(bounded)).byteLength).toBeLessThanOrEqual(
      EVENT_LIMITS.payloadBytes,
    );
    expect(decodeBraniacEvent(envelope({ payload: bounded })).ok).toBe(true);
  });

  it('projects the envelope into the unchanged state-contract activity shape', () => {
    expect(eventToLegacyActivity(envelope())).toEqual({
      id: 'event-1',
      at: '2026-08-28T00:00:00.000Z',
      kind: 'adapter.status_changed',
      severity: 'warning',
      title: 'System degraded',
      detail: 'Probe unavailable.',
      source: 'system',
    });
  });
});

describe('event deduplication', () => {
  it('suppresses repeated observations but emits recovery and a later failure episode', () => {
    const log = new ActivityLog(10);
    const failure = log.record(transition('offline'));
    const duplicate = log.record(transition('offline'));
    const recovery = log.record(transition('healthy'));
    const laterFailure = log.record(transition('offline'));

    expect(failure).not.toBeNull();
    expect(duplicate).toBeNull();
    expect(recovery).not.toBeNull();
    expect(laterFailure).not.toBeNull();
    expect(log.size).toBe(3);
    expect(new Set(log.list().map((event) => event.id)).size).toBe(3);
    expect(log.list().map((event) => event.payload.status)).toEqual(['offline', 'healthy', 'offline']);
  });

  it('does not retain sample events in activity and bounds dedupe state', () => {
    const log = new ActivityLog(3);
    expect(log.record({ ...transition('healthy'), semantics: 'sample' })).toBeNull();
    expect(log.size).toBe(0);

    for (let index = 0; index < 20; index += 1) {
      log.record({
        ...transition('offline'),
        target: { kind: 'adapter', id: `adapter-${index}` },
        dedupeGroup: `adapter.status:${index}`,
      });
    }
    expect(log.size).toBe(3);
    expect(log.dedupeSize).toBeLessThanOrEqual(6);
  });
});
