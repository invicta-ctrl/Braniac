import { describe, expect, it } from 'vitest';

import {
  DEFAULT_CONFIG,
  SAMPLING_LIMITS,
  isLoopbackHost,
  validateConfig,
} from '../../src/shared/schemas/config.js';

describe('validateConfig', () => {
  it('returns the documented defaults for empty input', () => {
    const result = validateConfig(undefined);
    expect(result.config).toEqual(DEFAULT_CONFIG);
    expect(result.errors).toEqual([]);
  });

  it('defaults the bind host to loopback', () => {
    expect(validateConfig({}).config.host).toBe('127.0.0.1');
  });

  it('accepts a valid partial configuration and fills the rest', () => {
    const result = validateConfig({ port: 8080, adapters: { system: true } });
    expect(result.config.port).toBe(8080);
    expect(result.config.sampling).toEqual(DEFAULT_CONFIG.sampling);
    expect(result.errors).toEqual([]);
  });

  it('rejects an out-of-range port without throwing', () => {
    const result = validateConfig({ port: 70000 });
    expect(result.errors.some((error) => error.includes('port'))).toBe(true);
    expect(result.config.port).toBe(DEFAULT_CONFIG.port);
  });

  it('reports type errors instead of crashing', () => {
    const result = validateConfig({ host: 42, port: 'nope', adapters: 'yes' });
    expect(result.errors).toHaveLength(3);
    expect(result.config).toEqual(DEFAULT_CONFIG);
  });

  it('raises a dangerously small sampling interval to the safe minimum', () => {
    const result = validateConfig({ sampling: { fastIntervalMs: 1 } });
    expect(result.config.sampling.fastIntervalMs).toBe(SAMPLING_LIMITS.minFastIntervalMs);
    expect(result.warnings.some((warning) => warning.includes('fastIntervalMs'))).toBe(true);
  });

  it('caps unbounded history and activity retention', () => {
    const result = validateConfig({
      sampling: { historySamples: 10_000_000, activityLimit: 10_000_000 },
    });
    expect(result.config.sampling.historySamples).toBe(SAMPLING_LIMITS.maxHistorySamples);
    expect(result.config.sampling.activityLimit).toBe(SAMPLING_LIMITS.maxActivityLimit);
  });

  it('keeps the deep interval from running faster than the fast interval', () => {
    const result = validateConfig({ sampling: { fastIntervalMs: 30000, slowIntervalMs: 6000 } });
    expect(result.config.sampling.slowIntervalMs).toBe(30000);
  });

  it('restores default thresholds when critical does not exceed warn', () => {
    const result = validateConfig({
      thresholds: { memoryWarnPercent: 95, memoryCriticalPercent: 60 },
    });
    expect(result.config.thresholds.memoryWarnPercent).toBe(
      DEFAULT_CONFIG.thresholds.memoryWarnPercent,
    );
    expect(result.config.thresholds.memoryCriticalPercent).toBe(
      DEFAULT_CONFIG.thresholds.memoryCriticalPercent,
    );
  });

  it('keeps the stale window above the sampling interval', () => {
    const result = validateConfig({
      sampling: { fastIntervalMs: 30000 },
      thresholds: { staleAfterMs: 2000 },
    });
    expect(result.config.thresholds.staleAfterMs).toBeGreaterThan(
      result.config.sampling.fastIntervalMs,
    );
  });

  it('warns when the configured host is not loopback', () => {
    const result = validateConfig({ host: '0.0.0.0' });
    expect(result.warnings.some((warning) => warning.includes('not loopback'))).toBe(true);
  });

  it('warns when the required system adapter is turned off', () => {
    const result = validateConfig({ adapters: { system: false } });
    expect(result.config.adapters.system).toBe(false);
    expect(result.warnings.some((warning) => warning.includes('system'))).toBe(true);
  });

  it('rejects a non-object root', () => {
    expect(validateConfig('a string').errors).toContain('config root must be a JSON object');
  });
});

describe('isLoopbackHost', () => {
  it.each(['127.0.0.1', '127.1.2.3', 'localhost', 'LOCALHOST', '::1', '[::1]'])(
    'treats %s as loopback',
    (host) => {
      expect(isLoopbackHost(host)).toBe(true);
    },
  );

  it.each(['0.0.0.0', '192.168.1.10', 'braniac.example.com'])(
    'treats %s as externally reachable',
    (host) => {
      expect(isLoopbackHost(host)).toBe(false);
    },
  );
});

describe('config/example.json', () => {
  it('validates cleanly and stays loopback-bound', async () => {
    const example = (await import('../../config/example.json', { with: { type: 'json' } })).default;
    const result = validateConfig(example);
    expect(result.errors).toEqual([]);
    expect(isLoopbackHost(result.config.host)).toBe(true);
  });
});
