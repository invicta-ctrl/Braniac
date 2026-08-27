import { describe, expect, it } from 'vitest';

import { cpuUsagePercent, percentOf, readCpuTicks } from '../../src/server/adapters/system/cpu.js';
import { parseNvidiaSmi } from '../../src/server/adapters/system/gpu.js';
import { extractDriveLetter } from '../../src/server/adapters/system/windows.js';
import { numberOrNull } from '../../src/server/adapters/system/deep-probe.js';
import { RingBuffer } from '../../src/server/state/history.js';
import { ActivityLog } from '../../src/server/events/activity-log.js';

describe('cpuUsagePercent', () => {
  it('returns null for the first sample, since no delta exists yet', () => {
    expect(cpuUsagePercent(null, { idle: 100, total: 200 })).toBeNull();
  });

  it('derives busy percentage from the tick delta', () => {
    expect(cpuUsagePercent({ idle: 1000, total: 2000 }, { idle: 1050, total: 2100 })).toBe(50);
  });

  it('reports 0 for a fully idle interval and 100 for a fully busy one', () => {
    expect(cpuUsagePercent({ idle: 0, total: 0 }, { idle: 100, total: 100 })).toBe(0);
    expect(cpuUsagePercent({ idle: 0, total: 0 }, { idle: 0, total: 100 })).toBe(100);
  });

  it('returns null rather than a wrong number when counters do not advance', () => {
    expect(cpuUsagePercent({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBeNull();
  });

  it('returns null when counters go backwards', () => {
    expect(cpuUsagePercent({ idle: 500, total: 1000 }, { idle: 100, total: 900 })).toBeNull();
  });

  it('reads real tick counters from this machine', () => {
    const ticks = readCpuTicks();
    expect(ticks.total).toBeGreaterThan(0);
    expect(ticks.idle).toBeGreaterThanOrEqual(0);
    expect(ticks.total).toBeGreaterThanOrEqual(ticks.idle);
  });
});

describe('percentOf', () => {
  it('computes a bounded percentage', () => {
    expect(percentOf(50, 200)).toBe(25);
  });

  it('returns null for a zero or missing total', () => {
    expect(percentOf(5, 0)).toBeNull();
    expect(percentOf(5, null)).toBeNull();
    expect(percentOf(null, 100)).toBeNull();
  });

  it('clamps above 100', () => {
    expect(percentOf(300, 100)).toBe(100);
  });
});

describe('parseNvidiaSmi', () => {
  it('normalizes a real-shaped csv row into bytes and percentages', () => {
    const sample = parseNvidiaSmi('NVIDIA GeForce RTX 3060 Laptop GPU, 14, 1024, 6144, 47\n');
    expect(sample).toEqual({
      name: 'NVIDIA GeForce RTX 3060 Laptop GPU',
      utilizationPercent: 14,
      memoryUsedBytes: 1024 * 1024 * 1024,
      memoryTotalBytes: 6144 * 1024 * 1024,
      temperatureCelsius: 47,
    });
  });

  it('returns null fields rather than zeros for [N/A] cells', () => {
    const sample = parseNvidiaSmi('GPU0, [N/A], [N/A], 4096, [N/A]');
    expect(sample?.utilizationPercent).toBeNull();
    expect(sample?.memoryUsedBytes).toBeNull();
    expect(sample?.temperatureCelsius).toBeNull();
    expect(sample?.memoryTotalBytes).toBe(4096 * 1024 * 1024);
  });

  it('returns null for empty or malformed output', () => {
    expect(parseNvidiaSmi('')).toBeNull();
    expect(parseNvidiaSmi('\n\n')).toBeNull();
    expect(parseNvidiaSmi('only, three, cells')).toBeNull();
  });
});

describe('extractDriveLetter', () => {
  it('reads the drive from a Windows path', () => {
    expect(extractDriveLetter('D:\\Documents\\Braniac')).toBe('D');
  });

  it('uppercases a lowercase drive', () => {
    expect(extractDriveLetter('c:/temp')).toBe('C');
  });

  it('falls back to C for a path with no drive letter', () => {
    expect(extractDriveLetter('/var/lib')).toBe('C');
    expect(extractDriveLetter('')).toBe('C');
  });
});

describe('numberOrNull', () => {
  it('accepts finite numbers and numeric strings', () => {
    expect(numberOrNull(12)).toBe(12);
    expect(numberOrNull('12.5')).toBe(12.5);
  });

  it('rejects non-finite and non-numeric values', () => {
    expect(numberOrNull(Number.NaN)).toBeNull();
    expect(numberOrNull(Number.POSITIVE_INFINITY)).toBeNull();
    expect(numberOrNull('abc')).toBeNull();
    expect(numberOrNull(null)).toBeNull();
    expect(numberOrNull(undefined)).toBeNull();
    expect(numberOrNull({})).toBeNull();
  });
});

describe('RingBuffer', () => {
  it('retains only the most recent entries once full', () => {
    const buffer = new RingBuffer<number>(3);
    for (const value of [1, 2, 3, 4, 5]) buffer.push(value);
    expect(buffer.toArray()).toEqual([3, 4, 5]);
    expect(buffer.length).toBe(3);
  });

  it('never grows past capacity under sustained writes', () => {
    const buffer = new RingBuffer<number>(10);
    for (let index = 0; index < 10_000; index += 1) buffer.push(index);
    expect(buffer.length).toBe(10);
    expect(buffer.toArray()).toEqual([9990, 9991, 9992, 9993, 9994, 9995, 9996, 9997, 9998, 9999]);
  });

  it('returns the newest entries first from latest()', () => {
    const buffer = new RingBuffer<number>(5);
    for (const value of [1, 2, 3, 4]) buffer.push(value);
    expect(buffer.latest(2)).toEqual([4, 3]);
  });

  it('rejects an invalid capacity', () => {
    expect(() => new RingBuffer<number>(0)).toThrow(RangeError);
    expect(() => new RingBuffer<number>(1.5)).toThrow(RangeError);
  });
});

describe('ActivityLog', () => {
  const eventInput = (title: string) => ({
    type: 'runtime.test_changed',
    category: 'runtime' as const,
    severity: 'info' as const,
    source: { adapterId: 'test', origin: 'unit' },
    target: null,
    payload: { title },
  });

  it('bounds retention and returns newest first', () => {
    const log = new ActivityLog(3);
    for (const title of ['a', 'b', 'c', 'd']) {
      log.record(eventInput(title));
    }
    expect(log.size).toBe(3);
    expect(log.list().map((event) => event.payload.title)).toEqual(['d', 'c', 'b']);
  });

  it('assigns unique ids to events recorded in the same millisecond', () => {
    const log = new ActivityLog(10);
    const ids = new Set(
      Array.from({ length: 20 }, () =>
        log.record({ ...eventInput('x'), at: 1_700_000_000_000 })!.id,
      ),
    );
    expect(ids.size).toBe(20);
  });

  it('normalizes optional fields', () => {
    const log = new ActivityLog(2);
    const event = log.record({ ...eventInput('x'), severity: 'warning' })!;
    expect(event.dedupeKey).toBeNull();
    expect(event.source).toEqual({ adapterId: 'test', origin: 'unit' });
    expect(Number.isNaN(Date.parse(event.occurredAt))).toBe(false);
  });
});
