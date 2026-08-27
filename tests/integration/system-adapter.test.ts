import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';

import { SystemAdapter } from '../../src/server/adapters/system/index.js';
import type { DeepProbeResult } from '../../src/server/adapters/system/deep-probe.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import { FRESHNESS_STATES } from '../../src/shared/types/core.js';

/**
 * These tests run the real adapter against this machine. They assert the
 * normalized contract and internal consistency, never specific values, so they
 * stay meaningful on any host.
 */

const REQUIRED_METRIC_IDS = [
  'cpu.usage',
  'cpu.count',
  'memory.physical',
  'memory.commit',
  'disk.primary',
  'system.uptime',
  'process.count',
  'gpu.utilization',
  'gpu.memory',
  'gpu.temperature',
];

function makeAdapter(overrides: Partial<ConstructorParameters<typeof SystemAdapter>[0]> = {}) {
  return new SystemAdapter({
    enabled: true,
    topProcessCount: 5,
    staleAfterMs: DEFAULT_CONFIG.thresholds.staleAfterMs,
    deepStaleAfterMs: 60_000,
    deepIntervalMs: 15_000,
    primaryPath: process.cwd(),
    ...overrides,
  });
}

describe('SystemAdapter against the real machine', () => {
  it('produces the full normalized metric set with real values', async () => {
    const adapter = makeAdapter();
    adapter.sampleFast(Date.now());
    await adapter.sampleDeep(Date.now());
    // A second fast sample gives the CPU counter a delta to work with.
    await new Promise((resolve) => setTimeout(resolve, 120));
    adapter.sampleFast(Date.now());

    const snapshot = adapter.buildSnapshot(Date.now());
    expect(snapshot).not.toBeNull();
    if (snapshot === null) return;

    expect(snapshot.metrics.map((metric) => metric.id).sort()).toEqual(
      [...REQUIRED_METRIC_IDS].sort(),
    );

    for (const metric of snapshot.metrics) {
      expect(FRESHNESS_STATES).toContain(metric.source.freshness);
      expect(metric.source.adapterId).toBe('system');
      // An available metric must carry a real number; an unavailable one must
      // carry null rather than a placeholder.
      if (metric.available) {
        expect(typeof metric.value === 'number' || metric.id === 'gpu.memory').toBe(true);
      } else {
        expect(metric.value).toBeNull();
        expect(metric.source.note).not.toBeNull();
      }
    }

    expect(snapshot.host.platform).toBe(os.platform());
    expect(snapshot.host.cpuCount).toBe(os.cpus().length);
  });

  it('reports real physical memory that agrees with node:os', async () => {
    const adapter = makeAdapter();
    adapter.sampleFast(Date.now());
    const snapshot = adapter.buildSnapshot(Date.now());
    const memory = snapshot?.metrics.find((metric) => metric.id === 'memory.physical');

    expect(memory?.available).toBe(true);
    expect(memory?.total).toBe(os.totalmem());
    expect(memory?.value).toBeGreaterThan(0);
    expect(memory?.value).toBeLessThanOrEqual(os.totalmem());
    expect(memory?.percent).toBeGreaterThan(0);
    expect(memory?.percent).toBeLessThanOrEqual(100);
  });

  it('derives CPU load from a real tick delta after two samples', async () => {
    const adapter = makeAdapter();
    adapter.sampleFast(Date.now());
    const first = adapter.buildSnapshot(Date.now())?.metrics.find((m) => m.id === 'cpu.usage');
    expect(first?.available).toBe(false);
    expect(first?.source.note).toContain('second sample');

    await new Promise((resolve) => setTimeout(resolve, 150));
    adapter.sampleFast(Date.now());
    const second = adapter.buildSnapshot(Date.now())?.metrics.find((m) => m.id === 'cpu.usage');

    expect(second?.available).toBe(true);
    expect(second?.value).toBeGreaterThanOrEqual(0);
    expect(second?.value).toBeLessThanOrEqual(100);
  });

  it('collects real, redacted process data with the Braniac process marked', async () => {
    const adapter = makeAdapter();
    adapter.sampleFast(Date.now());
    await adapter.sampleDeep(Date.now());

    const snapshot = adapter.buildSnapshot(Date.now());
    const processes = snapshot?.processes;
    expect(processes?.available).toBe(true);
    expect(processes?.top.length).toBeGreaterThan(0);
    expect(processes?.totalCount).toBeGreaterThan(0);

    for (const entry of processes?.top ?? []) {
      expect(entry.pid).toBeGreaterThan(0);
      expect(entry.memoryBytes).toBeGreaterThan(0);
      // Nothing path-like or argument-like may survive redaction.
      expect(entry.name).not.toMatch(/[\\/]/);
      expect(entry.name).not.toMatch(/--/);
      expect(entry.name.length).toBeLessThanOrEqual(48);
      expect(Object.keys(entry).sort()).toEqual(
        ['cpuSeconds', 'isBraniac', 'memoryBytes', 'memoryPercent', 'name', 'pid'].sort(),
      );
    }

    // Memory is sorted descending by the probe.
    const sizes = (processes?.top ?? []).map((entry) => entry.memoryBytes);
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
  });

  it('reports healthy after a successful real sample', async () => {
    const adapter = makeAdapter();
    adapter.sampleFast(Date.now());
    await adapter.sampleDeep(Date.now());

    const health = adapter.health(Date.now());
    expect(health.id).toBe('system');
    expect(health.required).toBe(true);
    expect(health.status).toBe('healthy');
    expect(health.freshness).toBe('live');
    expect(health.lastError).toBeNull();
  });
});

describe('SystemAdapter degradation', () => {
  const emptyProbe = async (): Promise<DeepProbeResult> => ({
    origin: 'test:none',
    commit: null,
    disk: null,
    processes: null,
    processTotalCount: null,
    notes: ['commit unavailable: probe not supported here'],
  });

  it('reports an unknown transition before the required adapter first attempts collection', () => {
    const adapter = makeAdapter();
    expect(adapter.health(Date.now())).toMatchObject({
      status: 'unconfigured',
      freshness: 'unknown',
      required: true,
    });
  });

  it('reports offline after a failed first attempt with no usable state', async () => {
    const adapter = makeAdapter({
      deepProbe: async () => {
        throw new Error('required probe failed');
      },
    });
    await adapter.sampleDeep(Date.now());
    expect(adapter.health(Date.now())).toMatchObject({
      status: 'offline',
      freshness: 'offline',
      required: true,
    });
  });

  it('keeps core telemetry when every optional field is missing', async () => {
    const adapter = makeAdapter({
      deepProbe: emptyProbe,
      gpuProbe: { sample: async () => null, unavailableReason: 'nvidia-smi is not available' },
    });
    adapter.sampleFast(Date.now());
    await adapter.sampleDeep(Date.now());
    adapter.sampleFast(Date.now());

    const snapshot = adapter.buildSnapshot(Date.now());
    expect(snapshot).not.toBeNull();

    const memory = snapshot?.metrics.find((metric) => metric.id === 'memory.physical');
    expect(memory?.available).toBe(true);

    for (const id of ['memory.commit', 'disk.primary', 'gpu.utilization']) {
      const metric = snapshot?.metrics.find((entry) => entry.id === id);
      expect(metric?.available).toBe(false);
      expect(metric?.value).toBeNull();
      expect(metric?.source.freshness).toBe('unknown');
      expect(metric?.source.note).toBeTruthy();
    }

    expect(snapshot?.processes.available).toBe(false);
    expect(snapshot?.processes.top).toEqual([]);
    expect(adapter.health(Date.now()).status).toBe('degraded');
  });

  it('survives a deep probe that throws', async () => {
    const adapter = makeAdapter({
      deepProbe: async () => {
        throw new Error('probe exploded at C:\\secret\\path');
      },
    });
    adapter.sampleFast(Date.now());
    await expect(adapter.sampleDeep(Date.now())).resolves.toBeUndefined();

    const health = adapter.health(Date.now());
    expect(health.status).toBe('degraded');
    // The redacted message must not carry the path from the raw error.
    expect(health.lastError).toBe('probe exploded at <path>');
  });

  it('reports nothing at all when the adapter is disabled', () => {
    const adapter = makeAdapter({ enabled: false });
    adapter.sampleFast(Date.now());
    expect(adapter.buildSnapshot(Date.now())).toBeNull();

    const health = adapter.health(Date.now());
    expect(health.status).toBe('disabled');
    expect(health.freshness).toBe('disabled');
  });

  it('marks telemetry stale once the sample ages past the window', () => {
    const adapter = makeAdapter({ staleAfterMs: 1000 });
    const sampledAt = Date.now();
    adapter.sampleFast(sampledAt);

    expect(adapter.health(sampledAt).freshness).toBe('live');
    expect(adapter.health(sampledAt + 1500).freshness).toBe('stale');
    expect(adapter.health(sampledAt + 1500).status).toBe('degraded');
    expect(adapter.buildSnapshot(sampledAt + 1500)?.freshness).toBe('stale');
  });
});

afterEach(() => {
  // Nothing to release: the adapter owns no timers of its own.
});
