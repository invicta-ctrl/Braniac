import type { ProcessSummary } from '../../../shared/types/core.js';

/**
 * Platform-independent result of the "slow" out-of-process sample.
 *
 * Every field is independently nullable: a probe that can only answer part of
 * the question still contributes what it found, and the aggregator represents
 * the rest as unavailable rather than guessing.
 */
export interface DeepProbeResult {
  /** Mechanism that produced this result, e.g. `windows:cim`. */
  origin: string;
  commit: { usedBytes: number; limitBytes: number } | null;
  disk: { mount: string; totalBytes: number; freeBytes: number } | null;
  /** Top memory consumers, pre-redacted, without the `isBraniac`/percent fields. */
  processes: RawProcess[] | null;
  processTotalCount: number | null;
  /** Redacted, human-readable reasons for any missing section. */
  notes: string[];
}

export type RawProcess = Omit<ProcessSummary, 'memoryPercent' | 'isBraniac'>;

export function emptyDeepProbe(origin: string, note: string): DeepProbeResult {
  return {
    origin,
    commit: null,
    disk: null,
    processes: null,
    processTotalCount: null,
    notes: [note],
  };
}

/** Read a finite number out of untrusted JSON, or null. */
export function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
