import { boundedExec } from './exec.js';
import { numberOrNull } from './deep-probe.js';

/**
 * Optional NVIDIA GPU telemetry via `nvidia-smi`.
 *
 * GPU data is explicitly optional for this slice: availability is probed once
 * with a short timeout, and if the tool is absent the sample is reported as
 * unavailable forever after. It never blocks or delays the rest of the sample,
 * and no value is ever invented.
 */

const PROBE_TIMEOUT_MS = 4000;

const QUERY_FIELDS = [
  'utilization.gpu',
  'memory.used',
  'memory.total',
  'temperature.gpu',
] as const;

export interface GpuSample {
  name: string | null;
  utilizationPercent: number | null;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
  temperatureCelsius: number | null;
}

export type GpuAvailability = 'unprobed' | 'available' | 'unavailable';

export class GpuProbe {
  private availability: GpuAvailability = 'unprobed';
  private note: string | null = null;

  get status(): GpuAvailability {
    return this.availability;
  }

  /** Reason the GPU is unavailable, already redacted. */
  get unavailableReason(): string | null {
    return this.note;
  }

  /**
   * One bounded sample. Returns null when `nvidia-smi` is missing or failed;
   * after the first failure the probe short-circuits and never spawns again.
   */
  async sample(): Promise<GpuSample | null> {
    if (this.availability === 'unavailable') return null;

    const run = await boundedExec(
      'nvidia-smi',
      [`--query-gpu=name,${QUERY_FIELDS.join(',')}`, '--format=csv,noheader,nounits'],
      { timeoutMs: PROBE_TIMEOUT_MS },
    );

    if (!run.ok) {
      this.availability = 'unavailable';
      this.note = run.error ?? 'no supported GPU telemetry source';
      return null;
    }

    const sample = parseNvidiaSmi(run.stdout);
    if (sample === null) {
      this.availability = 'unavailable';
      this.note = 'GPU probe returned no readable row';
      return null;
    }

    this.availability = 'available';
    this.note = null;
    return sample;
  }
}

/** Parse the first row of `nvidia-smi --format=csv,noheader,nounits` output. */
export function parseNvidiaSmi(stdout: string): GpuSample | null {
  const firstRow = stdout.split('\n').map((line) => line.trim()).find((line) => line !== '');
  if (firstRow === undefined) return null;

  const cells = firstRow.split(',').map((cell) => cell.trim());
  if (cells.length < 5) return null;

  const [name, utilization, memoryUsedMib, memoryTotalMib, temperature] = cells;
  const mib = 1024 * 1024;
  const used = numberOrNull(memoryUsedMib);
  const total = numberOrNull(memoryTotalMib);

  return {
    name: name === '' || name === '[N/A]' ? null : name,
    utilizationPercent: numberOrNull(utilization),
    memoryUsedBytes: used === null ? null : used * mib,
    memoryTotalBytes: total === null ? null : total * mib,
    temperatureCelsius: numberOrNull(temperature),
  };
}
