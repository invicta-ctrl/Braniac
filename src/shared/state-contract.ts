import {
  ADAPTER_STATUSES,
  CONTRACT_VERSION,
  FRESHNESS_STATES,
  type AdapterStatus,
  type BraniacState,
  type FreshnessState,
  type HealthResponse,
} from './types/core.js';
import { decodeBraniacEvent } from './event-contract.js';

export const SUPPORTED_STATE_CONTRACT_VERSIONS = [CONTRACT_VERSION] as const;

/** Valid status/freshness pairs for contract 1.0.0. */
export const ADAPTER_STATUS_FRESHNESS = {
  healthy: ['live', 'cached'],
  degraded: ['live', 'cached', 'stale', 'unknown'],
  offline: ['offline'],
  disabled: ['disabled'],
  // Compatibility-only startup/not-implemented transition.
  unconfigured: ['unknown'],
} as const satisfies Record<AdapterStatus, readonly FreshnessState[]>;

export type ContractFailureCode = 'malformed-contract' | 'unsupported-version';

export type ContractDecodeResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ContractFailureCode; message: string };

export interface AdapterStatusInput {
  enabled: boolean;
  attempted: boolean;
  freshness: FreshnessState;
  partialFailure?: boolean;
}

/** Central status derivation used by implemented adapters. */
export function deriveAdapterStatus(input: AdapterStatusInput): AdapterStatus {
  if (!input.enabled) return 'disabled';
  if (!input.attempted) return 'unconfigured';
  if (input.freshness === 'offline' || input.freshness === 'unknown') return 'offline';
  if (input.freshness === 'stale' || input.partialFailure) return 'degraded';
  return 'healthy';
}

export function isAdapterStatusFreshnessCompatible(
  status: AdapterStatus,
  freshness: FreshnessState,
): boolean {
  return (ADAPTER_STATUS_FRESHNESS[status] as readonly FreshnessState[]).includes(freshness);
}

export function sourceMetadataIssue(value: unknown): string | null {
  if (!isRecord(value)) return 'source metadata must be an object';
  if (!isNonEmptyString(value.adapterId)) return 'source adapterId must be a non-empty string';
  if (!isNonEmptyString(value.origin)) return 'source origin must be a non-empty string';
  if (!isNullableTimestamp(value.collectedAt)) return 'source collectedAt must be an ISO timestamp or null';
  if (!isFreshnessState(value.freshness)) return 'source freshness is unsupported';
  if (!isNullableNonNegativeNumber(value.ageMs)) return 'source ageMs must be non-negative or null';
  if (!isNullableString(value.note)) return 'source note must be a string or null';
  if (value.collectedAt === null && value.ageMs !== null) {
    return 'source ageMs must be null when collection time is unknown';
  }
  if (
    (value.freshness === 'live' || value.freshness === 'cached' || value.freshness === 'stale') &&
    value.collectedAt === null
  ) {
    return `${value.freshness} source data requires a successful collection time`;
  }
  return null;
}

export function adapterHealthIssue(value: unknown): string | null {
  if (!isRecord(value)) return 'adapter health must be an object';
  if (!isNonEmptyString(value.id)) return 'adapter id must be a non-empty string';
  if (!isNonEmptyString(value.label)) return 'adapter label must be a non-empty string';
  if (!isAdapterStatus(value.status)) return 'adapter status is unsupported';
  if (!isFreshnessState(value.freshness)) return 'adapter freshness is unsupported';
  if (typeof value.required !== 'boolean') return 'adapter required must be boolean';
  if (!isNullableTimestamp(value.lastSuccessAt)) return 'adapter lastSuccessAt must be an ISO timestamp or null';
  if (!isNullableTimestamp(value.lastErrorAt)) return 'adapter lastErrorAt must be an ISO timestamp or null';
  if (!isNullableString(value.lastError)) return 'adapter lastError must be a string or null';
  if (!isNullableString(value.detail)) return 'adapter detail must be a string or null';
  if (!isAdapterStatusFreshnessCompatible(value.status, value.freshness)) {
    return `adapter status ${value.status} contradicts freshness ${value.freshness}`;
  }
  return null;
}

export function decodeBraniacState(value: unknown): ContractDecodeResult<BraniacState> {
  if (!isRecord(value)) return malformed('State envelope is not an object.');
  const version = decodeVersion(value.contractVersion, 'state');
  if (!version.ok) return version;
  if (!isTimestamp(value.generatedAt)) return malformed('State envelope generatedAt is invalid.');
  if (!isRecord(value.runtime)) return malformed('State runtime health is missing.');
  if (value.runtime.contractVersion !== value.contractVersion) {
    return malformed('State and runtime contract versions disagree.');
  }
  if (!isRuntimeHealth(value.runtime)) return malformed('State runtime health is malformed.');
  if (value.system !== null && !isRecord(value.system)) return malformed('State system snapshot is malformed.');
  if (!Array.isArray(value.projects)) return malformed('State projects must be an array.');
  if (!Array.isArray(value.history)) return malformed('State history must be an array.');
  if (!Array.isArray(value.adapters)) return malformed('State adapters must be an array.');
  if (!Array.isArray(value.attention)) return malformed('State attention must be an array.');
  if (!Array.isArray(value.activity)) return malformed('State activity must be an array.');
  if (value.events !== undefined) {
    if (!Array.isArray(value.events)) return malformed('State events must be an array.');
    for (const event of value.events) {
      const decoded = decodeBraniacEvent(event);
      if (!decoded.ok) return malformed(`State event is malformed: ${decoded.message}`);
    }
  }

  for (const adapter of value.adapters) {
    const issue = adapterHealthIssue(adapter);
    if (issue !== null) return malformed(`State adapter health is malformed: ${issue}.`);
  }

  if (value.system !== null) {
    const issue = systemSourceIssue(value.system);
    if (issue !== null) return malformed(`State system source is malformed: ${issue}.`);
  }
  for (const project of value.projects) {
    if (!isRecord(project)) return malformed('State project is malformed.');
    const issue = sourceMetadataIssue(project.source);
    if (issue !== null) return malformed(`State project source is malformed: ${issue}.`);
  }

  // Additive unknown fields are intentionally ignored for 1.0.0 compatibility.
  return { ok: true, value: value as unknown as BraniacState };
}

export function decodeHealthResponse(value: unknown): ContractDecodeResult<HealthResponse> {
  if (!isRecord(value)) return malformed('Health response is not an object.');
  const version = decodeVersion(value.contractVersion, 'health');
  if (!version.ok) return version;
  if (!isRuntimeStatus(value.status)) return malformed('Health runtime status is unsupported.');
  if (!isNonEmptyString(value.version)) return malformed('Health application version is missing.');
  if (!isNonNegativeNumber(value.uptimeSeconds)) return malformed('Health uptime is malformed.');
  if (!isNonNegativeNumber(value.pid)) return malformed('Health pid is malformed.');
  if (!isTimestamp(value.startedAt) || !isTimestamp(value.generatedAt)) {
    return malformed('Health timestamps are malformed.');
  }
  if (!Array.isArray(value.adapters)) return malformed('Health adapters must be an array.');
  for (const adapter of value.adapters) {
    if (!isRecord(adapter) || !isNonEmptyString(adapter.id) || !isAdapterStatus(adapter.status)) {
      return malformed('Health adapter summary is malformed.');
    }
  }
  if (!isNonNegativeNumber(value.attentionCount) || !isNonNegativeNumber(value.streamClients)) {
    return malformed('Health counters are malformed.');
  }
  return { ok: true, value: value as unknown as HealthResponse };
}

function systemSourceIssue(system: Record<string, unknown>): string | null {
  if (!Array.isArray(system.metrics)) return 'metrics must be an array';
  for (const metric of system.metrics) {
    if (!isRecord(metric)) return 'metric must be an object';
    const issue = sourceMetadataIssue(metric.source);
    if (issue !== null) return issue;
  }
  if (!isRecord(system.processes)) return 'process snapshot must be an object';
  return sourceMetadataIssue(system.processes.source);
}

function decodeVersion(value: unknown, surface: string): ContractDecodeResult<never> | { ok: true } {
  if (typeof value !== 'string') return malformed(`${surface} contract version is missing.`);
  if (value !== CONTRACT_VERSION) {
    return {
      ok: false,
      code: 'unsupported-version',
      message: `Unsupported ${surface} contract version.`,
    };
  }
  return { ok: true };
}

function malformed(message: string): ContractDecodeResult<never> {
  return { ok: false, code: 'malformed-contract', message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAdapterStatus(value: unknown): value is AdapterStatus {
  return typeof value === 'string' && (ADAPTER_STATUSES as readonly string[]).includes(value);
}

function isFreshnessState(value: unknown): value is FreshnessState {
  return typeof value === 'string' && (FRESHNESS_STATES as readonly string[]).includes(value);
}

function isRuntimeStatus(value: unknown): boolean {
  return value === 'starting' || value === 'healthy' || value === 'degraded';
}

function isRuntimeHealth(value: Record<string, unknown>): boolean {
  return (
    isRuntimeStatus(value.status) &&
    isNonEmptyString(value.version) &&
    value.contractVersion === CONTRACT_VERSION &&
    isNonNegativeNumber(value.pid) &&
    isTimestamp(value.startedAt) &&
    isNonNegativeNumber(value.uptimeSeconds) &&
    isNonEmptyString(value.host) &&
    isNonNegativeNumber(value.port) &&
    isNonNegativeNumber(value.rssBytes) &&
    isNonNegativeNumber(value.heapUsedBytes) &&
    isNonNegativeNumber(value.fastSamplingIntervalMs) &&
    isNonNegativeNumber(value.slowSamplingIntervalMs) &&
    isNonNegativeNumber(value.streamClients) &&
    isNonNegativeNumber(value.sampleCount)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNullableNonNegativeNumber(value: unknown): value is number | null {
  return value === null || isNonNegativeNumber(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || isTimestamp(value);
}
