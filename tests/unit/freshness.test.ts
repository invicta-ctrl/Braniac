import { describe, expect, it } from 'vitest';

import { ageOf, buildSourceMetadata, computeFreshness, isUsable } from '../../src/shared/freshness.js';

const NOW = Date.parse('2026-08-26T12:00:00.000Z');
const iso = (offsetMs: number) => new Date(NOW - offsetMs).toISOString();

describe('computeFreshness', () => {
  it('reports live for a value from the current sample', () => {
    expect(
      computeFreshness({ collectedAt: iso(500), now: NOW, staleAfterMs: 20000, fromCurrentSample: true }),
    ).toBe('live');
  });

  it('reports cached for a recent value that is not from the current sample', () => {
    expect(
      computeFreshness({ collectedAt: iso(5000), now: NOW, staleAfterMs: 20000, fromCurrentSample: false }),
    ).toBe('cached');
  });

  it('reports stale once the value passes the freshness window', () => {
    expect(
      computeFreshness({ collectedAt: iso(20001), now: NOW, staleAfterMs: 20000, fromCurrentSample: true }),
    ).toBe('stale');
  });

  it('transitions live -> cached -> stale as time advances', () => {
    const collectedAt = iso(0);
    const at = (elapsed: number, fromCurrentSample: boolean) =>
      computeFreshness({ collectedAt, now: NOW + elapsed, staleAfterMs: 10000, fromCurrentSample });

    expect(at(0, true)).toBe('live');
    expect(at(5000, false)).toBe('cached');
    expect(at(10001, true)).toBe('stale');
  });

  it('reports unknown when nothing was ever collected', () => {
    expect(computeFreshness({ collectedAt: null, now: NOW, staleAfterMs: 20000 })).toBe('unknown');
  });

  it('reports unknown for an unparsable timestamp', () => {
    expect(computeFreshness({ collectedAt: 'not-a-date', now: NOW, staleAfterMs: 20000 })).toBe(
      'unknown',
    );
  });

  it('prefers disabled over every other state', () => {
    expect(
      computeFreshness({
        collectedAt: iso(0),
        now: NOW,
        staleAfterMs: 20000,
        disabled: true,
        offline: true,
        fromCurrentSample: true,
      }),
    ).toBe('disabled');
  });

  it('never lets an offline source report cached data as live', () => {
    expect(
      computeFreshness({
        collectedAt: iso(100),
        now: NOW,
        staleAfterMs: 20000,
        offline: true,
        fromCurrentSample: true,
      }),
    ).toBe('offline');
  });
});

describe('ageOf', () => {
  it('clamps a future timestamp to zero rather than reporting a negative age', () => {
    expect(ageOf(new Date(NOW + 5000).toISOString(), NOW)).toBe(0);
  });

  it('returns null for a missing or unparsable timestamp', () => {
    expect(ageOf(null, NOW)).toBeNull();
    expect(ageOf('nonsense', NOW)).toBeNull();
  });
});

describe('buildSourceMetadata', () => {
  it('carries provenance and age alongside the freshness state', () => {
    const meta = buildSourceMetadata({
      adapterId: 'system',
      origin: 'node:os',
      collectedAt: iso(3000),
      now: NOW,
      staleAfterMs: 20000,
      fromCurrentSample: false,
    });

    expect(meta).toMatchObject({
      adapterId: 'system',
      origin: 'node:os',
      freshness: 'cached',
      ageMs: 3000,
      note: null,
    });
  });
});

describe('isUsable', () => {
  it('treats only live and cached values as displayable numbers', () => {
    expect(isUsable('live')).toBe(true);
    expect(isUsable('cached')).toBe(true);
    for (const state of ['stale', 'unknown', 'offline', 'disabled'] as const) {
      expect(isUsable(state)).toBe(false);
    }
  });
});
