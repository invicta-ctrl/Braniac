import type {
  BraniacEventEnvelope,
  EventSeverity,
  LegacyActivityProjection,
} from '../event-contract.js';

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

/** Stable externally meaningful adapter outcomes. */
export const STABLE_ADAPTER_STATUSES = ['healthy', 'degraded', 'offline', 'disabled'] as const;

export type StableAdapterStatus = (typeof STABLE_ADAPTER_STATUSES)[number];

/**
 * Aggregate operational status of an adapter.
 *
 * `unconfigured` is the retained 1.0.0 compatibility transition for an enabled
 * adapter that has not made a first attempt or has no implementation yet. It is
 * never a successful or failed outcome and is valid only with `unknown`
 * freshness. New operational outcomes must use `StableAdapterStatus`.
 */
export type AdapterStatus = StableAdapterStatus | 'unconfigured';

export const ADAPTER_STATUSES: readonly AdapterStatus[] = [
  ...STABLE_ADAPTER_STATUSES,
  'unconfigured',
];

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

export type ActivitySeverity = EventSeverity;

/** Contract 1.0.0 compatibility projection of the versioned event envelope. */
export type ActivityEvent = LegacyActivityProjection;

export type { BraniacEventEnvelope };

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

/**
 * Where Braniac learned about a project.
 *
 * `registered` means a registry source names it; `discovered` means a project
 * source can currently read it. The distinction is what lets a registered
 * repository stay visible while it is unreachable, instead of silently
 * vanishing from the list.
 */
export type ProjectOrigin = 'registered' | 'discovered' | 'both';

/** One project as a registry source names it, before any live read. */
export interface RegistryEntry {
  /** Same identity basis as a discovered project: a hash of the root. */
  projectId: string;
  /** Absolute workspace root. */
  root: string;
  /** Operator-facing name from the registry, when it provides one. */
  label: string | null;
}

/**
 * Attribution for the registry that named a project.
 *
 * `authoritative` is false for interim sources. Braniac must not present a
 * non-authoritative list as governance, and the UI says which it is.
 */
export interface RegistryAttribution {
  sourceId: string;
  label: string;
  authoritative: boolean;
}

/** Identity of a repository/worktree as Braniac knows it. */
export interface RepositoryRef {
  /**
   * Stable key derived from the exact workspace root.
   *
   * Never the display name: two worktrees of one repository, or two
   * repositories with the same folder name, must not collide.
   */
  projectId: string;
  /** Adapter-native workspace handle, when the source provides one. */
  workspaceId: string | null;
  /** Registry label when one exists, otherwise the basename of the root. */
  name: string;
  /**
   * Absolute workspace root — this *is* the worktree identity.
   *
   * A linked worktree has its own root, so two worktrees of one repository are
   * already distinct projects. Braniac does not claim to know which worktrees
   * belong to the same repository: no source it reads reports that, and
   * inventing the linkage would be fabricating structure.
   *
   * A future remote profile would omit this field.
   */
  root: string | null;
  /** Shortened root for display, e.g. `…/Codex/Astral-Bridge`. */
  rootDisplay: string | null;
}

/** Normalized Git state. Every field is independently nullable. */
export interface GitState {
  branch: string | null;
  /**
   * True when HEAD points at a commit rather than a branch.
   *
   * Distinct from `branch === null`, which only means the branch is unknown.
   * A detached HEAD is a definite, reportable state, and inventing a branch
   * name for it would be fabricating structure.
   */
  detached: boolean;
  /** Full commit SHA; the UI abbreviates. */
  head: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  /** Null when the source could not determine cleanliness. */
  dirty: boolean | null;
  changedFiles: number | null;
  /** Line counts across the working tree, when the source reports them. */
  additions: number | null;
  deletions: number | null;
  /** Bounded, already-redacted sample of changed paths. */
  changedSample: string[];
}

/** Current accepted work, as reported by the source — never inferred. */
export interface ProjectCurrent {
  spec: string | null;
  slice: string | null;
  step: string | null;
  nextAction: string | null;
  /** Source-native recovery/checkpoint state, when exposed. */
  recoveryState: string | null;
}

export type ProjectStatus = 'active' | 'idle' | 'blocked' | 'offline' | 'unknown';

/** One repository/workspace, normalized. */
export interface ProjectState {
  repository: RepositoryRef;
  git: GitState;
  current: ProjectCurrent;
  status: ProjectStatus;
  /** How Braniac knows about this project. */
  origin: ProjectOrigin;
  /**
   * Whether a project source could actually read it on the last attempt.
   *
   * Deliberately separate from Git state: a repository can be perfectly healthy
   * and simply out of reach of the runtime Braniac is talking to.
   */
  reachable: boolean;
  /** The registry that named it, when one did. */
  registry: RegistryAttribution | null;
  /**
   * True for the source's primary/default workspace.
   *
   * Deliberately not "the workspace Braniac last opened": reading a workspace
   * can change which one a source considers current, and a status view must
   * not define the answer it reports.
   */
  selected: boolean;
  /** Redacted reason this project is degraded, when it is. */
  note: string | null;
  source: SourceMetadata;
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
  /** Repositories/workspaces reachable through a project source. */
  projects: ProjectState[];
  history: HistorySample[];
  adapters: AdapterHealth[];
  attention: AttentionItem[];
  activity: ActivityEvent[];
  /** Additive S2 event-envelope collection; activity remains the 1.0.0 projection. */
  events?: BraniacEventEnvelope[];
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
  /** Astral connection settings. Carries the env var *name*, never its value. */
  astral: {
    endpoint: string;
    tokenEnvVar: string;
    /** Whether that variable is set, so the operator can tell without it leaking. */
    tokenConfigured: boolean;
    refreshIntervalMs: number;
    staleAfterMs: number;
  };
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
