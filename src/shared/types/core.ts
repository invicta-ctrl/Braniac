/**
 * Braniac normalized contracts.
 *
 * These types are the only shape the frontend is allowed to depend on.
 * Provider/runtime-native payloads (PowerShell CIM objects, `os.cpus()` rows,
 * `nvidia-smi` CSV, future Astral responses) must be normalized into these
 * shapes inside `src/server/adapters/` before they leave the backend.
 *
 * Bump `CONTRACT_VERSION` when a change is not backward compatible for a
 * client that was built against the previous version.
 */

export const CONTRACT_VERSION = '1.0.0';

/**
 * How much a caller may trust a value right now.
 *
 * - `live`     — collected within the freshness window by a healthy source
 * - `cached`   — last known good value, still inside the acceptable window
 * - `stale`    — last known good value, older than the freshness window
 * - `unknown`  — the source is enabled and reachable but did not report a value
 * - `offline`  — the source is enabled but currently unreachable/failing
 * - `disabled` — the source is intentionally turned off in configuration
 */
export type FreshnessState = 'live' | 'cached' | 'stale' | 'unknown' | 'offline' | 'disabled';

export const FRESHNESS_STATES: readonly FreshnessState[] = [
  'live',
  'cached',
  'stale',
  'unknown',
  'offline',
  'disabled',
];

/** Aggregate operational status of an adapter. */
export type AdapterStatus = 'healthy' | 'degraded' | 'offline' | 'disabled' | 'unconfigured';

/** Provenance attached to every normalized datum exposed to the UI. */
export interface SourceMetadata {
  /** Stable adapter id, e.g. `system`. */
  adapterId: string;
  /** Concrete mechanism that produced the value, e.g. `node:os`, `windows:cim`. */
  origin: string;
  /** ISO timestamp of the successful collection this value came from. */
  collectedAt: string | null;
  freshness: FreshnessState;
  /** Age of `collectedAt` at the moment the envelope was generated. */
  ageMs: number | null;
  /** Short, already-redacted explanation for non-live states. */
  note: string | null;
}

export interface AdapterHealth {
  id: string;
  label: string;
  status: AdapterStatus;
  freshness: FreshnessState;
  /** Whether the alpha considers this adapter mandatory for a healthy runtime. */
  required: boolean;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  /** Redacted error summary. Never raw command output or environment data. */
  lastError: string | null;
  detail: string | null;
}

export type MetricUnit = 'percent' | 'bytes' | 'count' | 'seconds' | 'celsius';

/**
 * One normalized measurement.
 *
 * `available: false` means the source could not produce the value. Callers must
 * render that as unavailable rather than substituting a placeholder number.
 */
export interface SystemMetric {
  id: string;
  label: string;
  unit: MetricUnit;
  /** Primary value in `unit`, or null when unavailable. */
  value: number | null;
  /** Capacity for bounded metrics (total RAM, commit limit, disk size). */
  total: number | null;
  /** Pre-computed 0-100 utilization when the metric is bounded. */
  percent: number | null;
  available: boolean;
  source: SourceMetadata;
}

/** Deliberately bounded process view. No command lines, arguments, or owners. */
export interface ProcessSummary {
  pid: number;
  /** Executable/base name only, redacted and length-bounded. */
  name: string;
  memoryBytes: number;
  /** Share of physical RAM, when total RAM is known. */
  memoryPercent: number | null;
  /** Accumulated CPU seconds, when the platform reports it. */
  cpuSeconds: number | null;
  /** True for the Braniac runtime's own process. */
  isBraniac: boolean;
}

export interface ProcessSnapshot {
  available: boolean;
  /** Total number of processes seen, even though only the top N are listed. */
  totalCount: number | null;
  /** Top memory consumers, already redacted and truncated. */
  top: ProcessSummary[];
  source: SourceMetadata;
}

export type ActivitySeverity = 'info' | 'warning' | 'critical';

/**
 * A meaningful state transition. Events are emitted on change only — never once
 * per sampling tick — and retention is bounded in memory.
 */
export interface ActivityEvent {
  id: string;
  at: string;
  kind: string;
  severity: ActivitySeverity;
  title: string;
  detail: string | null;
  source: string;
}

export type AttentionSeverity = 'warning' | 'critical';

/** Something the operator should look at. Produced only by the attention engine. */
export interface AttentionItem {
  /** Stable key so raise/clear transitions can be de-duplicated across samples. */
  id: string;
  severity: AttentionSeverity;
  title: string;
  detail: string;
  source: string;
  /** ISO timestamp of when this item was first raised in the current episode. */
  since: string;
  /** Metric this item was derived from, when applicable. */
  metricId: string | null;
}

export interface HostDescriptor {
  platform: string;
  release: string;
  arch: string;
  /** Logical CPU count; null when unavailable. */
  cpuCount: number | null;
  /** CPU model string as reported by the OS. */
  cpuModel: string | null;
}

/** One retained point of the bounded telemetry history ring. */
export interface HistorySample {
  at: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
  commitPercent: number | null;
}

export interface SystemSnapshot {
  collectedAt: string;
  freshness: FreshnessState;
  host: HostDescriptor;
  /** Metric list rather than fixed fields so optional sources can be absent. */
  metrics: SystemMetric[];
  processes: ProcessSnapshot;
}

export type RuntimeStatus = 'starting' | 'healthy' | 'degraded';

export interface RuntimeHealth {
  status: RuntimeStatus;
  version: string;
  contractVersion: string;
  pid: number;
  startedAt: string;
  uptimeSeconds: number;
  host: string;
  port: number;
  rssBytes: number;
  heapUsedBytes: number;
  fastSamplingIntervalMs: number;
  slowSamplingIntervalMs: number;
  /** Currently attached SSE clients. */
  streamClients: number;
  /** Fast samples taken since start. */
  sampleCount: number;
}

/** The single envelope served by `/api/state` and pushed over SSE. */
export interface BraniacState {
  contractVersion: string;
  generatedAt: string;
  runtime: RuntimeHealth;
  system: SystemSnapshot | null;
  history: HistorySample[];
  adapters: AdapterHealth[];
  attention: AttentionItem[];
  activity: ActivityEvent[];
}

/** Safe, secret-free configuration view for the Settings screen. */
export interface PublicConfigView {
  host: string;
  port: number;
  loopbackOnly: boolean;
  sampling: {
    fastIntervalMs: number;
    slowIntervalMs: number;
    historySamples: number;
    activityLimit: number;
    topProcessCount: number;
  };
  thresholds: {
    memoryWarnPercent: number;
    memoryCriticalPercent: number;
    commitWarnPercent: number;
    commitCriticalPercent: number;
    diskWarnPercent: number;
    cpuWarnPercent: number;
    cpuSustainedSamples: number;
    hysteresisPercent: number;
    staleAfterMs: number;
  };
  adapters: { id: string; label: string; enabled: boolean; required: boolean }[];
  /** Where the effective configuration came from; never a secret value. */
  configSource: string;
}

export interface HealthResponse {
  status: RuntimeStatus;
  version: string;
  contractVersion: string;
  uptimeSeconds: number;
  pid: number;
  startedAt: string;
  generatedAt: string;
  adapters: { id: string; status: AdapterStatus }[];
  attentionCount: number;
  streamClients: number;
}
