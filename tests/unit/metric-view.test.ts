import { describe, expect, it } from 'vitest';

import {
  adapterTone,
  barScale,
  mergeAttention,
  metricTone,
  streamAttentionItem,
} from '../../src/client/lib/metrics.js';
import type { AttentionItem, SystemMetric } from '../../src/shared/types/core.js';

/**
 * Presentation-layer derivations.
 *
 * `barScale` is covered here rather than through the DOM because the value is
 * pure arithmetic; that the scale actually lands on screen is asserted against
 * a real browser in the smoke suite.
 */

function metric(overrides: Partial<SystemMetric> = {}): SystemMetric {
  return {
    id: 'memory.physical',
    label: 'Physical memory',
    unit: 'bytes',
    value: 1,
    total: 2,
    percent: 50,
    available: true,
    source: {
      adapterId: 'system',
      origin: 'test',
      collectedAt: null,
      freshness: 'live',
      ageMs: null,
      note: null,
    },
    ...overrides,
  };
}

describe('barScale', () => {
  it('maps a percentage onto a 0-1 track', () => {
    expect(barScale(0)).toBe(0);
    expect(barScale(50)).toBe(0.5);
    expect(barScale(100)).toBe(1);
  });

  it('preserves fractional precision', () => {
    expect(barScale(79.1)).toBeCloseTo(0.791, 5);
    expect(barScale(0.4)).toBeCloseTo(0.004, 5);
  });

  it('clamps a value above 100 so the fill cannot overflow its track', () => {
    expect(barScale(100.4)).toBe(1);
    expect(barScale(1000)).toBe(1);
  });

  it('clamps a negative value to an empty bar', () => {
    expect(barScale(-0.1)).toBe(0);
    expect(barScale(-50)).toBe(0);
  });

  it('renders an empty bar rather than NaN, which would drop the fill', () => {
    // `scaleX(NaN)` is an invalid transform, and Math.min/max propagate NaN.
    expect(barScale(Number.NaN)).toBe(0);
  });

  it('clamps infinities like any other out-of-range value', () => {
    expect(barScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(barScale(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

describe('metricTone', () => {
  const attention: AttentionItem[] = [
    {
      id: 'memory.physical.pressure',
      severity: 'critical',
      title: 'Physical memory critical',
      detail: '',
      source: 'system',
      since: new Date(0).toISOString(),
      metricId: 'memory.physical',
    },
  ];

  it('takes severity from the attention item the backend already raised', () => {
    expect(metricTone(metric(), attention)).toBe('crit');
  });

  it('is calm when no attention item references the metric', () => {
    expect(metricTone(metric(), [])).toBe('ok');
  });

  it('is neutral for an unavailable metric, never a status colour', () => {
    expect(metricTone(metric({ available: false }), attention)).toBe('idle');
    expect(metricTone(null, attention)).toBe('idle');
  });
});

describe('adapterTone', () => {
  it('reserves colour for real operational status', () => {
    expect(adapterTone('healthy')).toBe('ok');
    expect(adapterTone('degraded')).toBe('warn');
    expect(adapterTone('offline')).toBe('crit');
    expect(adapterTone('disabled')).toBe('idle');
    expect(adapterTone('unconfigured')).toBe('idle');
  });
});

describe('mergeAttention', () => {
  it('sorts critical items above warnings regardless of origin', () => {
    const serverWarning: AttentionItem = {
      id: 'disk.primary.pressure',
      severity: 'warning',
      title: 'Primary volume nearly full',
      detail: '',
      source: 'system',
      since: new Date(0).toISOString(),
      metricId: 'disk.primary',
    };

    const merged = mergeAttention([serverWarning], [streamAttentionItem(0)]);
    expect(merged.map((item) => item.severity)).toEqual(['critical', 'warning']);
    expect(merged[0]?.source).toBe('browser');
  });
});
