/**
 * Braniac runtime configuration contract, defaults, and validation.
 *
 * Validation is hand-written rather than schema-library driven to keep the
 * dependency surface small (AGENTS.md: "avoid dependencies that do not
 * materially simplify the current slice"). It is shared so the server, the
 * doctor script, and tests all agree on one definition.
 */

export interface SamplingConfig {
  /** Cheap in-process sample (CPU/RAM via `node:os`). */
  fastIntervalMs: number;
  /** Expensive out-of-process sample (processes, commit, disk, GPU). */
  slowIntervalMs: number;
  /** Bounded telemetry history ring size. */
  historySamples: number;
  /** Bounded in-memory activity retention. */
  activityLimit: number;
  /** How many top memory consumers to expose. */
  topProcessCount: number;
}

export interface ThresholdConfig {
  memoryWarnPercent: number;
  memoryCriticalPercent: number;
  commitWarnPercent: number;
  commitCriticalPercent: number;
  diskWarnPercent: number;
  cpuWarnPercent: number;
  /** Consecutive fast samples above `cpuWarnPercent` before raising attention. */
  cpuSustainedSamples: number;
  /**
   * How far a value must fall back below a threshold before the item clears.
   *
   * Without this, a machine sitting exactly at the threshold raises and clears
   * the same item every sampling tick and floods the activity log.
   */
  hysteresisPercent: number;
  /** Age after which telemetry is considered stale. */
  staleAfterMs: number;
}

export interface AdapterToggles {
  system: boolean;
  astral: boolean;
  cognee: boolean;
  tokscale: boolean;
  modelRouter: boolean;
}

/**
 * Astral Bridge connection settings.
 *
 * No credential is ever stored here. When the local Astral runtime requires a
 * token, Braniac reads it from the environment variable named by
 * `tokenEnvVar`, so the tracked example config stays secret-free and a public
 * clone needs no edit to remain safe.
 */
export interface AstralConfig {
  /** Base URL of the local Astral HTTP runtime. */
  endpoint: string;
  /** Environment variable holding the bearer token, when auth is enabled. */
  tokenEnvVar: string;
  /**
   * Path to a protected file holding the bearer token, read by the launcher.
   *
   * Only the *path* lives in configuration. The launcher reads the file at
   * start and injects the value into the runtime's own environment for that
   * process alone, so the credential never reaches configuration, Git, the
   * API, the UI, logs, or a persistent environment variable.
   *
   * Null means no file is configured; the runtime then relies on the
   * environment variable already being set, or runs unauthenticated.
   */
  tokenFile: string | null;
  /** How often the full repository sweep runs. */
  refreshIntervalMs: number;
  /** Hard bound on any single Astral request. */
  requestTimeoutMs: number;
  /** Age at which project state stops counting as usable. */
  staleAfterMs: number;
  /** Upper bound on repositories tracked, so a large registry cannot flood. */
  maxProjects: number;
  /** Changed paths sampled per repository for display. */
  changedSampleSize: number;
}

/**
 * One entry in the interim project registry.
 *
 * A convenience list the owner maintains — not repository governance. It is
 * reported as non-authoritative and is intended to be replaced by Context Vault
 * without changing anything downstream of the registry.
 */
export interface ProjectEntryConfig {
  /** Absolute workspace root. Identity is derived from this, not from a name. */
  root: string;
  /** Operator-facing name; falls back to the directory basename. */
  label?: string;
}

export interface BraniacConfig {
  host: string;
  port: number;
  sampling: SamplingConfig;
  thresholds: ThresholdConfig;
  adapters: AdapterToggles;
  astral: AstralConfig;
  /** Known projects, independent of what any one runtime can reach. */
  projects: ProjectEntryConfig[];
}

export const DEFAULT_CONFIG: BraniacConfig = {
  host: '127.0.0.1',
  port: 7410,
  sampling: {
    fastIntervalMs: 2000,
    slowIntervalMs: 15000,
    historySamples: 120,
    activityLimit: 100,
    topProcessCount: 8,
  },
  thresholds: {
    memoryWarnPercent: 80,
    memoryCriticalPercent: 92,
    commitWarnPercent: 80,
    commitCriticalPercent: 92,
    diskWarnPercent: 90,
    cpuWarnPercent: 90,
    cpuSustainedSamples: 5,
    hysteresisPercent: 3,
    staleAfterMs: 20000,
  },
  adapters: {
    system: true,
    astral: true,
    cognee: false,
    tokscale: false,
    modelRouter: false,
  },
  astral: {
    endpoint: 'http://127.0.0.1:8787',
    tokenEnvVar: 'ASTRAL_BRIDGE_HTTP_TOKEN',
    tokenFile: null,
    refreshIntervalMs: 15000,
    requestTimeoutMs: 10000,
    staleAfterMs: 60000,
    maxProjects: 12,
    changedSampleSize: 6,
  },
  projects: [],
};

/** Upper bound on registry entries, so a large list cannot flood the envelope. */
export const MAX_REGISTERED_PROJECTS = 50;

/**
 * Lower bounds that protect the host machine from Braniac itself.
 * Braniac exists partly to detect unhealthy runtimes; it must not become one.
 */
export const SAMPLING_LIMITS = {
  minFastIntervalMs: 500,
  maxFastIntervalMs: 300_000,
  minSlowIntervalMs: 5_000,
  maxSlowIntervalMs: 900_000,
  minHistorySamples: 10,
  maxHistorySamples: 2000,
  minActivityLimit: 10,
  maxActivityLimit: 1000,
  minTopProcessCount: 1,
  maxTopProcessCount: 25,
} as const;

export interface ConfigValidationResult {
  config: BraniacConfig;
  errors: string[];
  warnings: string[];
}

type Unknown = Record<string, unknown>;

function asObject(value: unknown): Unknown | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Unknown)
    : null;
}

function readNumber(
  raw: Unknown | null,
  key: string,
  fallback: number,
  path: string,
  errors: string[],
): number {
  const value = raw?.[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push(`${path}.${key} must be a finite number`);
    return fallback;
  }
  return value;
}

function readBoolean(
  raw: Unknown | null,
  key: string,
  fallback: boolean,
  path: string,
  errors: string[],
): boolean {
  const value = raw?.[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') {
    errors.push(`${path}.${key} must be a boolean`);
    return fallback;
  }
  return value;
}

function clamp(
  value: number,
  min: number,
  max: number,
  path: string,
  warnings: string[],
): number {
  const rounded = Math.round(value);
  if (rounded < min) {
    warnings.push(`${path} raised from ${rounded} to the minimum ${min}`);
    return min;
  }
  if (rounded > max) {
    warnings.push(`${path} lowered from ${rounded} to the maximum ${max}`);
    return max;
  }
  return rounded;
}

function clampPercent(value: number, path: string, warnings: string[]): number {
  if (value < 1 || value > 100) {
    const bounded = Math.min(100, Math.max(1, value));
    warnings.push(`${path} clamped from ${value} to ${bounded}`);
    return bounded;
  }
  return value;
}

/**
 * Normalize arbitrary parsed JSON into a usable config.
 *
 * Unknown/invalid fields never throw: they are reported and the safe default is
 * used, so a hand-edited local config cannot make Braniac unstartable.
 */
export function validateConfig(input: unknown): ConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw = asObject(input);

  if (input !== undefined && raw === null) {
    errors.push('config root must be a JSON object');
  }

  const host = typeof raw?.host === 'string' && raw.host.trim() !== ''
    ? raw.host.trim()
    : DEFAULT_CONFIG.host;
  if (raw?.host !== undefined && typeof raw.host !== 'string') {
    errors.push('host must be a string');
  }
  if (!isLoopbackHost(host)) {
    warnings.push(
      `host ${host} is not loopback; Braniac will be reachable from other machines`,
    );
  }

  const portRaw = readNumber(raw, 'port', DEFAULT_CONFIG.port, 'config', errors);
  let port = Math.round(portRaw);
  if (port < 1 || port > 65535) {
    errors.push(`port must be between 1 and 65535 (got ${port})`);
    port = DEFAULT_CONFIG.port;
  }

  const samplingRaw = asObject(raw?.sampling);
  if (raw?.sampling !== undefined && samplingRaw === null) {
    errors.push('sampling must be an object');
  }
  const d = DEFAULT_CONFIG.sampling;
  const sampling: SamplingConfig = {
    fastIntervalMs: clamp(
      readNumber(samplingRaw, 'fastIntervalMs', d.fastIntervalMs, 'sampling', errors),
      SAMPLING_LIMITS.minFastIntervalMs,
      SAMPLING_LIMITS.maxFastIntervalMs,
      'sampling.fastIntervalMs',
      warnings,
    ),
    slowIntervalMs: clamp(
      readNumber(samplingRaw, 'slowIntervalMs', d.slowIntervalMs, 'sampling', errors),
      SAMPLING_LIMITS.minSlowIntervalMs,
      SAMPLING_LIMITS.maxSlowIntervalMs,
      'sampling.slowIntervalMs',
      warnings,
    ),
    historySamples: clamp(
      readNumber(samplingRaw, 'historySamples', d.historySamples, 'sampling', errors),
      SAMPLING_LIMITS.minHistorySamples,
      SAMPLING_LIMITS.maxHistorySamples,
      'sampling.historySamples',
      warnings,
    ),
    activityLimit: clamp(
      readNumber(samplingRaw, 'activityLimit', d.activityLimit, 'sampling', errors),
      SAMPLING_LIMITS.minActivityLimit,
      SAMPLING_LIMITS.maxActivityLimit,
      'sampling.activityLimit',
      warnings,
    ),
    topProcessCount: clamp(
      readNumber(samplingRaw, 'topProcessCount', d.topProcessCount, 'sampling', errors),
      SAMPLING_LIMITS.minTopProcessCount,
      SAMPLING_LIMITS.maxTopProcessCount,
      'sampling.topProcessCount',
      warnings,
    ),
  };

  if (sampling.slowIntervalMs < sampling.fastIntervalMs) {
    warnings.push('sampling.slowIntervalMs is below fastIntervalMs; raising it to match');
    sampling.slowIntervalMs = sampling.fastIntervalMs;
  }

  const thresholdsRaw = asObject(raw?.thresholds);
  if (raw?.thresholds !== undefined && thresholdsRaw === null) {
    errors.push('thresholds must be an object');
  }
  const t = DEFAULT_CONFIG.thresholds;
  const thresholds: ThresholdConfig = {
    memoryWarnPercent: clampPercent(
      readNumber(thresholdsRaw, 'memoryWarnPercent', t.memoryWarnPercent, 'thresholds', errors),
      'thresholds.memoryWarnPercent',
      warnings,
    ),
    memoryCriticalPercent: clampPercent(
      readNumber(
        thresholdsRaw,
        'memoryCriticalPercent',
        t.memoryCriticalPercent,
        'thresholds',
        errors,
      ),
      'thresholds.memoryCriticalPercent',
      warnings,
    ),
    commitWarnPercent: clampPercent(
      readNumber(thresholdsRaw, 'commitWarnPercent', t.commitWarnPercent, 'thresholds', errors),
      'thresholds.commitWarnPercent',
      warnings,
    ),
    commitCriticalPercent: clampPercent(
      readNumber(
        thresholdsRaw,
        'commitCriticalPercent',
        t.commitCriticalPercent,
        'thresholds',
        errors,
      ),
      'thresholds.commitCriticalPercent',
      warnings,
    ),
    diskWarnPercent: clampPercent(
      readNumber(thresholdsRaw, 'diskWarnPercent', t.diskWarnPercent, 'thresholds', errors),
      'thresholds.diskWarnPercent',
      warnings,
    ),
    cpuWarnPercent: clampPercent(
      readNumber(thresholdsRaw, 'cpuWarnPercent', t.cpuWarnPercent, 'thresholds', errors),
      'thresholds.cpuWarnPercent',
      warnings,
    ),
    cpuSustainedSamples: clamp(
      readNumber(
        thresholdsRaw,
        'cpuSustainedSamples',
        t.cpuSustainedSamples,
        'thresholds',
        errors,
      ),
      1,
      60,
      'thresholds.cpuSustainedSamples',
      warnings,
    ),
    hysteresisPercent: clamp(
      readNumber(thresholdsRaw, 'hysteresisPercent', t.hysteresisPercent, 'thresholds', errors),
      0,
      25,
      'thresholds.hysteresisPercent',
      warnings,
    ),
    staleAfterMs: clamp(
      readNumber(thresholdsRaw, 'staleAfterMs', t.staleAfterMs, 'thresholds', errors),
      1000,
      600_000,
      'thresholds.staleAfterMs',
      warnings,
    ),
  };

  if (thresholds.memoryCriticalPercent <= thresholds.memoryWarnPercent) {
    warnings.push('thresholds.memoryCriticalPercent must exceed memoryWarnPercent; using defaults');
    thresholds.memoryWarnPercent = t.memoryWarnPercent;
    thresholds.memoryCriticalPercent = t.memoryCriticalPercent;
  }
  if (thresholds.commitCriticalPercent <= thresholds.commitWarnPercent) {
    warnings.push('thresholds.commitCriticalPercent must exceed commitWarnPercent; using defaults');
    thresholds.commitWarnPercent = t.commitWarnPercent;
    thresholds.commitCriticalPercent = t.commitCriticalPercent;
  }
  if (thresholds.staleAfterMs <= sampling.fastIntervalMs) {
    warnings.push('thresholds.staleAfterMs must exceed sampling.fastIntervalMs; raising it');
    thresholds.staleAfterMs = sampling.fastIntervalMs * 3;
  }

  const adaptersRaw = asObject(raw?.adapters);
  if (raw?.adapters !== undefined && adaptersRaw === null) {
    errors.push('adapters must be an object');
  }
  const a = DEFAULT_CONFIG.adapters;
  const adapters: AdapterToggles = {
    system: readToggle(adaptersRaw, 'system', a.system, errors),
    astral: readToggle(adaptersRaw, 'astral', a.astral, errors),
    cognee: readToggle(adaptersRaw, 'cognee', a.cognee, errors),
    tokscale: readToggle(adaptersRaw, 'tokscale', a.tokscale, errors),
    modelRouter: readToggle(adaptersRaw, 'modelRouter', a.modelRouter, errors),
  };

  if (!adapters.system) {
    warnings.push('adapters.system is disabled; Braniac will report no machine telemetry');
  }

  const astral = readAstralConfig(raw, adaptersRaw, errors, warnings);
  const projects = readProjects(raw, errors, warnings);

  return {
    config: { host, port, sampling, thresholds, adapters, astral, projects },
    errors,
    warnings,
  };
}

/**
 * The interim project registry list.
 *
 * A malformed entry is reported and skipped rather than rejected wholesale: one
 * bad line in a convenience list must not stop Braniac from starting.
 */
function readProjects(
  raw: Unknown | null,
  errors: string[],
  warnings: string[],
): ProjectEntryConfig[] {
  const value = raw?.projects;
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('projects must be an array');
    return [];
  }

  const projects: ProjectEntryConfig[] = [];
  value.forEach((item, index) => {
    const entry = asObject(item);
    const root = typeof entry?.root === 'string' ? entry.root.trim() : '';
    if (root === '') {
      errors.push(`projects[${index}].root must be a non-empty string`);
      return;
    }

    const label = entry?.label;
    if (label !== undefined && typeof label !== 'string') {
      errors.push(`projects[${index}].label must be a string`);
      return;
    }

    if (projects.length >= MAX_REGISTERED_PROJECTS) {
      warnings.push(`projects truncated to the first ${MAX_REGISTERED_PROJECTS} entries`);
      return;
    }
    projects.push(label === undefined ? { root } : { root, label });
  });

  return projects;
}

/**
 * An adapter toggle may be a bare boolean or an object with `enabled`.
 *
 * The object form is what adapters with their own settings naturally grow into,
 * and accepting both means an existing config keeps working unchanged.
 */
function readToggle(
  raw: Unknown | null,
  key: string,
  fallback: boolean,
  errors: string[],
): boolean {
  const value = raw?.[key];
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;

  const nested = asObject(value);
  if (nested === null) {
    errors.push(`adapters.${key} must be a boolean or an object with "enabled"`);
    return fallback;
  }
  return readBoolean(nested, 'enabled', fallback, `adapters.${key}`, errors);
}

/**
 * Astral settings, accepted either at the config root (`astral`) or nested
 * inside `adapters.astral`, since that is where a reader naturally looks.
 */
function readAstralConfig(
  raw: Unknown | null,
  adaptersRaw: Unknown | null,
  errors: string[],
  warnings: string[],
): AstralConfig {
  const nested = asObject(adaptersRaw?.astral);
  const rootLevel = asObject(raw?.astral);
  if (raw?.astral !== undefined && rootLevel === null) {
    errors.push('astral must be an object');
  }
  const source: Unknown | null =
    rootLevel !== null || nested !== null ? { ...(nested ?? {}), ...(rootLevel ?? {}) } : null;

  const d = DEFAULT_CONFIG.astral;
  const endpointRaw = source?.endpoint;
  let endpoint = d.endpoint;
  if (typeof endpointRaw === 'string' && endpointRaw.trim() !== '') {
    endpoint = endpointRaw.trim().replace(/\/+$/, '');
  } else if (endpointRaw !== undefined) {
    errors.push('astral.endpoint must be a non-empty string');
  }

  let parsedEndpoint: URL | null = null;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    errors.push(`astral.endpoint is not a valid URL (${endpoint})`);
    endpoint = d.endpoint;
  }
  if (parsedEndpoint !== null && !isLoopbackHost(parsedEndpoint.hostname)) {
    warnings.push(
      `astral.endpoint ${parsedEndpoint.hostname} is not loopback; Braniac expects a local Astral runtime`,
    );
  }

  const tokenEnvRaw = source?.tokenEnvVar;
  let tokenEnvVar = d.tokenEnvVar;
  if (typeof tokenEnvRaw === 'string' && tokenEnvRaw.trim() !== '') {
    tokenEnvVar = tokenEnvRaw.trim();
  } else if (tokenEnvRaw !== undefined) {
    errors.push('astral.tokenEnvVar must be a non-empty string');
  }
  // A literal credential in config is a mistake worth failing on, not ignoring.
  if (typeof source?.token === 'string') {
    errors.push(
      'astral.token is not supported; use astral.tokenFile to point at a protected file',
    );
  }

  const tokenFileRaw = source?.tokenFile;
  let tokenFile: string | null = null;
  if (typeof tokenFileRaw === 'string' && tokenFileRaw.trim() !== '') {
    tokenFile = tokenFileRaw.trim();
  } else if (tokenFileRaw !== undefined && tokenFileRaw !== null) {
    errors.push('astral.tokenFile must be a non-empty string or null');
  }

  const astral: AstralConfig = {
    endpoint,
    tokenEnvVar,
    tokenFile,
    refreshIntervalMs: clamp(
      readNumber(source, 'refreshIntervalMs', d.refreshIntervalMs, 'astral', errors),
      2000,
      600_000,
      'astral.refreshIntervalMs',
      warnings,
    ),
    requestTimeoutMs: clamp(
      readNumber(source, 'requestTimeoutMs', d.requestTimeoutMs, 'astral', errors),
      1000,
      120_000,
      'astral.requestTimeoutMs',
      warnings,
    ),
    staleAfterMs: clamp(
      readNumber(source, 'staleAfterMs', d.staleAfterMs, 'astral', errors),
      5000,
      3_600_000,
      'astral.staleAfterMs',
      warnings,
    ),
    maxProjects: clamp(
      readNumber(source, 'maxProjects', d.maxProjects, 'astral', errors),
      1,
      100,
      'astral.maxProjects',
      warnings,
    ),
    changedSampleSize: clamp(
      readNumber(source, 'changedSampleSize', d.changedSampleSize, 'astral', errors),
      0,
      50,
      'astral.changedSampleSize',
      warnings,
    ),
  };

  if (astral.staleAfterMs <= astral.refreshIntervalMs) {
    warnings.push('astral.staleAfterMs must exceed astral.refreshIntervalMs; raising it');
    astral.staleAfterMs = astral.refreshIntervalMs * 3;
  }

  return astral;
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '127.0.0.1' ||
    normalized.startsWith('127.')
  );
}
