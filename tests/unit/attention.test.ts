import { describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import {
  AttentionTracker,
  evaluateAttention,
  isCpuSustained,
} from '../../src/server/state/attention.js';
import type {
  AdapterHealth,
  HistorySample,
  SystemMetric,
  SystemSnapshot,
} from '../../src/shared/types/core.js';

const NOW = Date.parse('2026-08-26T12:00:00.000Z');
const thresholds = DEFAULT_CONFIG.thresholds;

function metric(id: string, percent: number | null, available = true): SystemMetric {
  return {
    id,
    label: id,
    unit: 'bytes',
    value: percent,
    total: 100,
    percent,
    available,
    source: {
      adapterId: 'system',
      origin: 'test',
      collectedAt: new Date(NOW).toISOString(),
      freshness: 'live',
      ageMs: 0,
      note: null,
    },
  };
}

function snapshot(metrics: SystemMetric[], freshness: SystemSnapshot['freshness'] = 'live'): SystemSnapshot {
  return {
    collectedAt: new Date(NOW).toISOString(),
    freshness,
    host: { platform: 'test', release: '1', arch: 'x64', cpuCount: 8, cpuModel: 'test' },
    metrics,
    processes: {
      available: false,
      totalCount: null,
      top: [],
      source: {
        adapterId: 'system',
        origin: 'test',
        collectedAt: null,
        freshness: 'unknown',
        ageMs: null,
        note: null,
      },
    },
  };
}

function adapter(overrides: Partial<AdapterHealth> = {}): AdapterHealth {
  return {
    id: 'system',
    label: 'System telemetry',
    status: 'healthy',
    freshness: 'live',
    required: true,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastError: null,
    detail: null,
    ...overrides,
  };
}

const base = { now: NOW, thresholds, history: [] as HistorySample[], adapters: [adapter()] };

describe('evaluateAttention — memory thresholds', () => {
  it('stays silent below the warning threshold', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 79.9)]) });
    expect(items).toEqual([]);
  });

  it('raises a warning exactly at the warning threshold', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 80)]) });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'memory.physical.pressure', severity: 'warning' });
  });

  it('escalates to critical at the critical threshold', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 92)]) });
    expect(items[0]).toMatchObject({ id: 'memory.physical.pressure', severity: 'critical' });
  });

  it('ignores a metric that is unavailable', () => {
    const items = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', null, false)]),
    });
    expect(items).toEqual([]);
  });
});

describe('evaluateAttention — commit and disk', () => {
  it('raises commit pressure when the metric exists', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('memory.commit', 95)]) });
    expect(items[0]).toMatchObject({ id: 'memory.commit.pressure', severity: 'critical' });
  });

  it('does not invent commit pressure when the metric is unavailable', () => {
    const items = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.commit', null, false)]),
    });
    expect(items).toEqual([]);
  });

  it('warns on a nearly full primary volume', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('disk.primary', 91)]) });
    expect(items[0]?.id).toBe('disk.primary.pressure');
  });
});

describe('evaluateAttention — adapters and staleness', () => {
  it('raises a critical item when a required adapter is offline', () => {
    const items = evaluateAttention({
      ...base,
      system: null,
      adapters: [adapter({ status: 'offline', lastError: 'probe timed out' })],
    });
    expect(items[0]).toMatchObject({
      id: 'adapter.system.offline',
      severity: 'critical',
      detail: 'probe timed out',
    });
  });

  it('raises a warning for a degraded adapter', () => {
    const items = evaluateAttention({
      ...base,
      system: null,
      adapters: [adapter({ status: 'degraded', detail: 'deep probe degraded' })],
    });
    expect(items[0]).toMatchObject({ id: 'adapter.system.degraded', severity: 'warning' });
  });

  it('does not raise anything for a disabled optional adapter', () => {
    const items = evaluateAttention({
      ...base,
      system: null,
      adapters: [adapter({ id: 'astral', status: 'disabled', required: false })],
    });
    expect(items).toEqual([]);
  });

  it('raises a stale telemetry warning when the snapshot goes stale', () => {
    const items = evaluateAttention({ ...base, system: snapshot([], 'stale') });
    expect(items.some((item) => item.id === 'telemetry.stale')).toBe(true);
  });
});

describe('isCpuSustained', () => {
  const sample = (cpuPercent: number | null): HistorySample => ({
    at: new Date(NOW).toISOString(),
    cpuPercent,
    memoryPercent: null,
    commitPercent: null,
  });

  it('ignores a single busy sample', () => {
    expect(isCpuSustained([sample(99)], thresholds)).toBe(false);
  });

  it('requires a full window of busy samples', () => {
    expect(isCpuSustained(Array.from({ length: 4 }, () => sample(99)), thresholds)).toBe(false);
    expect(isCpuSustained(Array.from({ length: 5 }, () => sample(99)), thresholds)).toBe(true);
  });

  it('resets when any sample in the window is below the threshold', () => {
    const history = [sample(99), sample(99), sample(10), sample(99), sample(99)];
    expect(isCpuSustained(history, thresholds)).toBe(false);
  });

  it('treats an unavailable sample as not sustained', () => {
    const history = [sample(99), sample(99), sample(null), sample(99), sample(99)];
    expect(isCpuSustained(history, thresholds)).toBe(false);
  });

  it('holds a raised item through a single dip below the threshold', () => {
    // Regression: a machine oscillating around 90% raised and cleared the same
    // item every few seconds, filling the activity log with the same two lines.
    const history = [sample(99), sample(99), sample(88), sample(99), sample(99)];
    expect(isCpuSustained(history, thresholds, true)).toBe(true);
  });

  it('releases only when the whole window falls below the release threshold', () => {
    const stillBusy = [sample(80), sample(80), sample(80), sample(80), sample(95)];
    expect(isCpuSustained(stillBusy, thresholds, true)).toBe(true);

    const recovered = [sample(80), sample(80), sample(80), sample(80), sample(80)];
    expect(isCpuSustained(recovered, thresholds, true)).toBe(false);
  });

  it('does not let an unreadable sample raise or clear the item', () => {
    const history = [sample(99), sample(99), sample(null), sample(99), sample(99)];
    expect(isCpuSustained(history, thresholds, true)).toBe(true);
    expect(isCpuSustained(history, thresholds, false)).toBe(false);
  });

  it('holds state until the window has enough samples', () => {
    expect(isCpuSustained([sample(10)], thresholds, true)).toBe(true);
    expect(isCpuSustained([sample(99)], thresholds, false)).toBe(false);
  });

  it('does not flap while CPU oscillates around the threshold', () => {
    const tracker = new AttentionTracker();
    const readings = [95, 99, 97, 96, 98, 88, 99, 85, 97, 91, 89, 99, 92, 87, 95];
    const history: HistorySample[] = [];
    let transitions = 0;

    readings.forEach((cpuPercent, index) => {
      history.push(sample(cpuPercent));
      const raised = evaluateAttention({
        ...base,
        system: snapshot([]),
        history,
        activeSeverities: tracker.activeSeverities,
      });
      const result = tracker.reconcile(raised, NOW + index * 2000);
      transitions += result.opened.length + result.closed.length;
    });

    expect(transitions).toBe(1);
    expect([...tracker.activeSeverities.keys()]).toContain('cpu.usage.sustained');
  });
});

describe('evaluateAttention — hysteresis', () => {
  const activeAs = (severity: 'warning' | 'critical') =>
    new Map([['memory.physical.pressure', severity] as const]);

  it('holds a raised item while the value hovers just under the threshold', () => {
    // 78% is below the 80% warn threshold but within the 3-point release band.
    const items = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 78)]),
      activeSeverities: activeAs('warning'),
    });
    expect(items[0]?.id).toBe('memory.physical.pressure');
  });

  it('clears once the value drops past the release band', () => {
    const items = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 76.9)]),
      activeSeverities: activeAs('warning'),
    });
    expect(items).toEqual([]);
  });

  it('still requires the full threshold to raise in the first place', () => {
    const items = evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 78)]) });
    expect(items).toEqual([]);
  });

  it('requires the full critical threshold to escalate from a warning', () => {
    // 90% is inside the relaxed critical band (92 - 3) but must not escalate,
    // or a value resting near 90% would toggle severity on every sample.
    const held = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 90)]),
      activeSeverities: activeAs('warning'),
    });
    expect(held[0]?.severity).toBe('warning');

    const escalated = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 92)]),
      activeSeverities: activeAs('warning'),
    });
    expect(escalated[0]?.severity).toBe('critical');
  });

  it('holds critical until the value falls through the relaxed critical band', () => {
    const stillCritical = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 90)]),
      activeSeverities: activeAs('critical'),
    });
    expect(stillCritical[0]?.severity).toBe('critical');

    const deescalated = evaluateAttention({
      ...base,
      system: snapshot([metric('memory.physical', 88.5)]),
      activeSeverities: activeAs('critical'),
    });
    expect(deescalated[0]?.severity).toBe('warning');
  });

  it('does not flap when a value oscillates across the warn threshold', () => {
    // Regression: a machine sitting at ~80% RAM previously raised and cleared
    // the same item every sampling tick, flooding the activity log.
    expect(countTransitions([80.2, 79.8, 80.4, 79.5, 80.1, 79.9, 80.3])).toBe(1);
  });

  it('does not flap between warning and critical near the critical threshold', () => {
    // Regression: under real load at ~89-90% RAM the item alternated between
    // "Physical memory pressure" and "Physical memory critical" every 2s.
    expect(countTransitions([90.0, 89.4, 88.6, 90.0, 89.7, 88.9, 90.1])).toBe(1);
  });

  /** Raise/clear/escalate transitions produced by a run of RAM percentages. */
  function countTransitions(percentages: number[]): number {
    const tracker = new AttentionTracker();
    let transitions = 0;
    percentages.forEach((percent, index) => {
      const raised = evaluateAttention({
        ...base,
        system: snapshot([metric('memory.physical', percent)]),
        activeSeverities: tracker.activeSeverities,
      });
      const result = tracker.reconcile(raised, NOW + index * 2000);
      transitions += result.opened.length + result.closed.length;
    });
    return transitions;
  }
});

describe('AttentionTracker', () => {
  it('keeps a stable since timestamp across ticks', () => {
    const tracker = new AttentionTracker();
    const raised = evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 85)]) });

    const first = tracker.reconcile(raised, NOW);
    const second = tracker.reconcile(raised, NOW + 60_000);

    expect(first.opened).toHaveLength(1);
    expect(second.opened).toHaveLength(0);
    expect(second.items[0]?.since).toBe(first.items[0]?.since);
  });

  it('reports a close when the condition goes away', () => {
    const tracker = new AttentionTracker();
    tracker.reconcile(
      evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 85)]) }),
      NOW,
    );

    const cleared = tracker.reconcile(
      evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 40)]) }),
      NOW + 2000,
    );

    expect(cleared.items).toEqual([]);
    // The source travels with the closure so a cleared row is attributed like
    // the raised one rather than defaulting to the runtime itself.
    expect(cleared.closed).toEqual([
      { id: 'memory.physical.pressure', title: 'Physical memory pressure', source: 'system' },
    ]);
    expect([...tracker.activeSeverities.keys()]).toEqual([]);
  });

  it('announces an escalation from warning to critical as a new episode', () => {
    const tracker = new AttentionTracker();
    tracker.reconcile(
      evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 85)]) }),
      NOW,
    );

    const escalated = tracker.reconcile(
      evaluateAttention({ ...base, system: snapshot([metric('memory.physical', 95)]) }),
      NOW + 2000,
    );

    expect(escalated.opened).toHaveLength(1);
    expect(escalated.opened[0]?.severity).toBe('critical');
    expect(escalated.items[0]?.since).toBe(new Date(NOW + 2000).toISOString());
  });

  it('sorts critical items above warnings', () => {
    const tracker = new AttentionTracker();
    const { items } = tracker.reconcile(
      evaluateAttention({
        ...base,
        system: snapshot([metric('memory.physical', 95), metric('disk.primary', 91)]),
      }),
      NOW,
    );
    expect(items.map((item) => item.severity)).toEqual(['critical', 'warning']);
  });
});
