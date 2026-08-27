import { describe, expect, it } from 'vitest';

import { pendingAdapterHealth } from '../../src/server/adapters/registry.js';
import { EVENT_SCHEMA_VERSION, type BraniacEventEnvelope } from '../../src/shared/event-contract.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import {
  adapterHealthIssue,
  decodeBraniacState,
  decodeHealthResponse,
  deriveAdapterStatus,
  isAdapterStatusFreshnessCompatible,
  sourceMetadataIssue,
} from '../../src/shared/state-contract.js';
import {
  CONTRACT_VERSION,
  type AdapterHealth,
  type BraniacState,
  type HealthResponse,
} from '../../src/shared/types/core.js';

const NOW = '2026-08-28T00:00:00.000Z';

function adapter(overrides: Partial<AdapterHealth> = {}): AdapterHealth {
  return {
    id: 'system',
    label: 'System telemetry',
    status: 'healthy',
    freshness: 'live',
    required: true,
    lastSuccessAt: NOW,
    lastErrorAt: null,
    lastError: null,
    detail: null,
    ...overrides,
  };
}

function state(overrides: Partial<BraniacState> = {}): BraniacState {
  return {
    contractVersion: CONTRACT_VERSION,
    generatedAt: NOW,
    runtime: {
      status: 'healthy',
      version: '0.1.0',
      contractVersion: CONTRACT_VERSION,
      pid: 42,
      startedAt: NOW,
      uptimeSeconds: 10,
      host: '127.0.0.1',
      port: 4317,
      rssBytes: 1,
      heapUsedBytes: 1,
      fastSamplingIntervalMs: 2000,
      slowSamplingIntervalMs: 15000,
      streamClients: 1,
      sampleCount: 5,
    },
    system: null,
    projects: [],
    history: [],
    adapters: [adapter()],
    attention: [],
    activity: [],
    ...overrides,
  };
}

function health(overrides: Partial<HealthResponse> = {}): HealthResponse {
  return {
    status: 'healthy',
    version: '0.1.0',
    contractVersion: CONTRACT_VERSION,
    uptimeSeconds: 10,
    pid: 42,
    startedAt: NOW,
    generatedAt: NOW,
    adapters: [{ id: 'system', status: 'healthy' }],
    attentionCount: 0,
    streamClients: 1,
    ...overrides,
  };
}

function event(overrides: Partial<BraniacEventEnvelope> = {}): BraniacEventEnvelope {
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: 'event-1',
    type: 'runtime.started',
    category: 'runtime',
    occurredAt: NOW,
    source: { adapterId: 'runtime', origin: 'test' },
    target: { kind: 'runtime', id: 'braniac' },
    severity: 'info',
    semantics: 'transition',
    dedupeKey: null,
    payload: { title: 'Braniac started' },
    ...overrides,
  };
}

describe('adapter status and freshness contract', () => {
  it('derives stable outcomes and preserves an explicit pre-attempt transition', () => {
    expect(deriveAdapterStatus({ enabled: false, attempted: false, freshness: 'disabled' })).toBe(
      'disabled',
    );
    expect(deriveAdapterStatus({ enabled: true, attempted: false, freshness: 'unknown' })).toBe(
      'unconfigured',
    );
    expect(deriveAdapterStatus({ enabled: true, attempted: true, freshness: 'offline' })).toBe(
      'offline',
    );
    expect(deriveAdapterStatus({ enabled: true, attempted: true, freshness: 'stale' })).toBe(
      'degraded',
    );
    expect(
      deriveAdapterStatus({ enabled: true, attempted: true, freshness: 'live', partialFailure: true }),
    ).toBe('degraded');
    expect(deriveAdapterStatus({ enabled: true, attempted: true, freshness: 'cached' })).toBe(
      'healthy',
    );
  });

  it('defines valid status/freshness combinations and rejects contradictions', () => {
    expect(isAdapterStatusFreshnessCompatible('healthy', 'live')).toBe(true);
    expect(isAdapterStatusFreshnessCompatible('healthy', 'cached')).toBe(true);
    expect(isAdapterStatusFreshnessCompatible('degraded', 'stale')).toBe(true);
    expect(isAdapterStatusFreshnessCompatible('offline', 'offline')).toBe(true);
    expect(isAdapterStatusFreshnessCompatible('disabled', 'disabled')).toBe(true);
    expect(isAdapterStatusFreshnessCompatible('unconfigured', 'unknown')).toBe(true);

    expect(isAdapterStatusFreshnessCompatible('healthy', 'stale')).toBe(false);
    expect(isAdapterStatusFreshnessCompatible('offline', 'live')).toBe(false);
    expect(isAdapterStatusFreshnessCompatible('disabled', 'unknown')).toBe(false);
    expect(isAdapterStatusFreshnessCompatible('unconfigured', 'disabled')).toBe(false);
  });

  it('validates complete adapter health without fabricating a replacement state', () => {
    expect(adapterHealthIssue(adapter())).toBeNull();
    expect(adapterHealthIssue(adapter({ status: 'unconfigured', freshness: 'unknown' }))).toBeNull();
    expect(adapterHealthIssue(adapter({ status: 'offline', freshness: 'live' }))).toContain(
      'contradicts',
    );
  });

  it('keeps enabled not-yet-implemented adapters unknown rather than disabled', () => {
    const pending = pendingAdapterHealth({ ...DEFAULT_CONFIG.adapters, cognee: true });
    expect(pending.find((entry) => entry.id === 'cognee')).toMatchObject({
      status: 'unconfigured',
      freshness: 'unknown',
    });
    expect(pending.find((entry) => entry.id === 'tokscale')).toMatchObject({
      status: 'disabled',
      freshness: 'disabled',
    });
  });

  it('requires age to derive from a successful collection', () => {
    expect(
      sourceMetadataIssue({
        adapterId: 'system',
        origin: 'test',
        collectedAt: null,
        freshness: 'unknown',
        ageMs: null,
        note: null,
      }),
    ).toBeNull();
    expect(
      sourceMetadataIssue({
        adapterId: 'system',
        origin: 'test',
        collectedAt: null,
        freshness: 'live',
        ageMs: 0,
        note: null,
      }),
    ).toContain('ageMs must be null');
  });
});

describe('state contract compatibility boundary', () => {
  it('accepts the authoritative version and ignores additive unknown fields', () => {
    const value = { ...state(), futureOptionalField: { safeToIgnore: true } };
    const decoded = decodeBraniacState(value);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.value.contractVersion).toBe(CONTRACT_VERSION);
  });

  it('accepts the additive event collection but rejects a malformed envelope locally', () => {
    expect(decodeBraniacState(state({ events: [event()] })).ok).toBe(true);
    expect(
      decodeBraniacState({ ...state(), events: [{ ...event(), schemaVersion: '9.0.0' }] }),
    ).toMatchObject({ ok: false, code: 'malformed-contract' });
  });

  it('rejects an unsupported version explicitly', () => {
    const value = state({ contractVersion: '2.0.0' });
    value.runtime.contractVersion = '2.0.0';
    expect(decodeBraniacState(value)).toMatchObject({
      ok: false,
      code: 'unsupported-version',
    });
  });

  it('rejects malformed or internally inconsistent normalized state', () => {
    expect(decodeBraniacState({ ...state(), projects: 'provider-native-value' })).toMatchObject({
      ok: false,
      code: 'malformed-contract',
    });
    expect(
      decodeBraniacState({
        ...state(),
        adapters: [adapter({ status: 'healthy', freshness: 'offline' })],
      }),
    ).toMatchObject({ ok: false, code: 'malformed-contract' });
  });

  it('applies the same accepted version semantics to health responses', () => {
    expect(decodeHealthResponse(health()).ok).toBe(true);
    expect(decodeHealthResponse(health({ contractVersion: '9.0.0' }))).toMatchObject({
      ok: false,
      code: 'unsupported-version',
    });
  });
});
