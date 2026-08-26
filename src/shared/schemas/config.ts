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

export interface BraniacConfig {
  host: string;
  port: number;
  sampling: SamplingConfig;
  thresholds: ThresholdConfig;
  adapters: AdapterToggles;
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
    astral: false,
    cognee: false,
    tokscale: false,
    modelRouter: false,
  },
};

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
    system: readBoolean(adaptersRaw, 'system', a.system, 'adapters', errors),
    astral: readBoolean(adaptersRaw, 'astral', a.astral, 'adapters', errors),
    cognee: readBoolean(adaptersRaw, 'cognee', a.cognee, 'adapters', errors),
    tokscale: readBoolean(adaptersRaw, 'tokscale', a.tokscale, 'adapters', errors),
    modelRouter: readBoolean(adaptersRaw, 'modelRouter', a.modelRouter, 'adapters', errors),
  };

  if (!adapters.system) {
    warnings.push('adapters.system is disabled; Braniac will report no machine telemetry');
  }

  return { config: { host, port, sampling, thresholds, adapters }, errors, warnings };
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
