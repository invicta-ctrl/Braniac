import os from 'node:os';

/**
 * CPU utilization from the delta of cumulative per-core tick counters.
 *
 * `os.cpus()` reports totals since boot, so a single reading only yields the
 * average since boot. Braniac keeps the previous reading and derives the busy
 * ratio for the interval between the two samples, which is both accurate and
 * free of any external process spawn.
 */

export interface CpuTicksSnapshot {
  idle: number;
  total: number;
}

export function readCpuTicks(cpus: os.CpuInfo[] = os.cpus()): CpuTicksSnapshot {
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

/**
 * Busy percentage between two tick snapshots.
 *
 * Returns null for the first sample (no previous reading) and for any
 * non-advancing or counter-reset pair, so callers report "unknown" rather than
 * a fabricated number.
 */
export function cpuUsagePercent(
  previous: CpuTicksSnapshot | null,
  current: CpuTicksSnapshot,
): number | null {
  if (previous === null) return null;

  const totalDelta = current.total - previous.total;
  const idleDelta = current.idle - previous.idle;
  if (totalDelta <= 0 || idleDelta < 0) return null;

  const busyRatio = 1 - idleDelta / totalDelta;
  return roundPercent(Math.min(1, Math.max(0, busyRatio)) * 100);
}

export function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Percentage of `total` used by `used`, or null when the total is unusable. */
export function percentOf(used: number | null, total: number | null): number | null {
  if (used === null || total === null || !Number.isFinite(used) || !Number.isFinite(total)) {
    return null;
  }
  if (total <= 0) return null;
  return roundPercent(Math.min(100, Math.max(0, (used / total) * 100)));
}
