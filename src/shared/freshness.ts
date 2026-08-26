import type { FreshnessState, SourceMetadata } from './types/core.js';

export interface FreshnessInput {
  /** ISO timestamp of the last successful collection, or null if never. */
  collectedAt: string | null;
  /** Reference time in epoch ms. */
  now: number;
  /** Age after which a value stops counting as usable. */
  staleAfterMs: number;
  /** Configuration disabled the source entirely. */
  disabled?: boolean;
  /** The source is enabled but currently failing/unreachable. */
  offline?: boolean;
  /**
   * The value came directly from the sample that is being published right now,
   * rather than being carried over from an earlier successful collection.
   */
  fromCurrentSample?: boolean;
}

/**
 * Single place that decides `live | cached | stale | unknown | offline | disabled`.
 *
 * Ordering matters: an explicitly disabled source is never reported as offline,
 * and an offline source with a usable last-known value is still reported as
 * offline so cached data cannot masquerade as live.
 */
export function computeFreshness(input: FreshnessInput): FreshnessState {
  if (input.disabled) return 'disabled';
  if (input.offline) return 'offline';
  if (input.collectedAt === null) return 'unknown';

  const ageMs = ageOf(input.collectedAt, input.now);
  if (ageMs === null) return 'unknown';
  if (ageMs > input.staleAfterMs) return 'stale';
  return input.fromCurrentSample ? 'live' : 'cached';
}

/** Age in ms of an ISO timestamp, clamped at 0. Null when unparsable. */
export function ageOf(collectedAt: string | null, now: number): number | null {
  if (collectedAt === null) return null;
  const parsed = Date.parse(collectedAt);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, now - parsed);
}

export interface SourceMetadataInput extends FreshnessInput {
  adapterId: string;
  origin: string;
  note?: string | null;
}

export function buildSourceMetadata(input: SourceMetadataInput): SourceMetadata {
  return {
    adapterId: input.adapterId,
    origin: input.origin,
    collectedAt: input.collectedAt,
    freshness: computeFreshness(input),
    ageMs: ageOf(input.collectedAt, input.now),
    note: input.note ?? null,
  };
}

/** True when the value behind this freshness state should be shown as a number. */
export function isUsable(freshness: FreshnessState): boolean {
  return freshness === 'live' || freshness === 'cached';
}
