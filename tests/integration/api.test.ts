import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRuntime, type BraniacRuntime } from '../../src/server/runtime.js';
import { EVENT_SCHEMA_VERSION, decodeBraniacEvent } from '../../src/shared/event-contract.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import { decodeBraniacState, decodeHealthResponse } from '../../src/shared/state-contract.js';
import type {
  BraniacState,
  HealthResponse,
  PublicConfigView,
  SystemSnapshot,
} from '../../src/shared/types/core.js';

/** Full-stack HTTP checks against a real runtime on an ephemeral port. */

let runtime: BraniacRuntime;
let baseUrl: string;

async function startRuntime(overrides: Partial<typeof DEFAULT_CONFIG> = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    ...overrides,
    // Port 0 lets the OS pick a free port so tests never collide with a real
    // Braniac instance the owner may be running.
    port: 0,
    host: '127.0.0.1',
    sampling: { ...DEFAULT_CONFIG.sampling, fastIntervalMs: 500, slowIntervalMs: 5000 },
    // These cover the machine-telemetry surface. The project source has its
    // own suites, and leaving it on here would make the results depend on
    // whether an Astral runtime happens to be up on this machine.
    adapters: { ...DEFAULT_CONFIG.adapters, astral: false },
  };
  runtime = createRuntime({
    config,
    version: 'test',
    configSource: 'test-defaults',
    // A fixture rather than `dist/client`, so these tests never depend on a
    // prior build having been run. The real build is covered by the browser
    // smoke suite.
    clientRoot: path.join(process.cwd(), 'tests', 'fixtures', 'client'),
  });
  const address = await runtime.listen();
  baseUrl = `http://127.0.0.1:${address.port}`;
}

beforeEach(async () => {
  await startRuntime();
});

afterEach(async () => {
  await runtime.close();
});

describe('GET /api/health', () => {
  it('reports the Braniac runtime state', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = (await response.json()) as HealthResponse;
    expect(decodeHealthResponse(body).ok).toBe(true);
    expect(body.status).toMatch(/healthy|degraded|starting/);
    expect(body.pid).toBe(process.pid);
    expect(body.version).toBe('test');
    expect(body.contractVersion).toBe('1.0.0');
    expect(body.adapters.map((adapter) => adapter.id)).toEqual([
      'system',
      'astral',
      'cognee',
      'tokscale',
      'modelRouter',
    ]);
  });

  it('is never cached', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('GET /api/state', () => {
  it('returns the full normalized envelope with real telemetry', async () => {
    const body = (await (await fetch(`${baseUrl}/api/state`)).json()) as BraniacState;

    expect(decodeBraniacState(body).ok).toBe(true);
    expect(body.contractVersion).toBe('1.0.0');
    expect(body.runtime.contractVersion).toBe(body.contractVersion);
    expect(Number.isNaN(Date.parse(body.generatedAt))).toBe(false);
    expect(body.runtime.pid).toBe(process.pid);
    expect(body.system).not.toBeNull();
    expect(body.history.length).toBeGreaterThan(0);
    expect(Array.isArray(body.attention)).toBe(true);

    const memory = body.system?.metrics.find((metric) => metric.id === 'memory.physical');
    expect(memory?.available).toBe(true);
    expect(memory?.value).toBeGreaterThan(0);
  });

  it('records the runtime start as a real activity event', async () => {
    const body = (await (await fetch(`${baseUrl}/api/state`)).json()) as BraniacState;
    expect(body.activity.some((event) => event.kind === 'runtime.started')).toBe(true);
    expect(body.events?.some((event) => event.type === 'runtime.started')).toBe(true);
    expect(body.events?.every((event) => event.schemaVersion === EVENT_SCHEMA_VERSION)).toBe(true);
    expect(body.events?.every((event) => decodeBraniacEvent(event).ok)).toBe(true);
    expect(body.events?.map((event) => event.id)).toEqual(body.activity.map((event) => event.id));
  });

  it('reports unimplemented adapters truthfully rather than as healthy', async () => {
    const body = (await (await fetch(`${baseUrl}/api/state`)).json()) as BraniacState;
    for (const adapter of body.adapters) {
      if (adapter.id === 'system') {
        expect(adapter.status).toMatch(/healthy|degraded/);
        continue;
      }
      expect(adapter.status).toBe('disabled');
      expect(adapter.freshness).toBe('disabled');
      expect(adapter.lastSuccessAt).toBeNull();
    }
  });
});

describe('GET /api/system', () => {
  it('returns the normalized snapshot', async () => {
    const body = (await (await fetch(`${baseUrl}/api/system`)).json()) as SystemSnapshot;
    expect(body.metrics.length).toBeGreaterThan(0);
    expect(body.host.platform).toBeTruthy();
  });
});

describe('GET /api/config', () => {
  it('exposes only safe configuration values', async () => {
    const body = (await (await fetch(`${baseUrl}/api/config`)).json()) as PublicConfigView;

    expect(body.host).toBe('127.0.0.1');
    expect(body.loopbackOnly).toBe(true);
    expect(body.sampling.fastIntervalMs).toBe(500);
    expect(body.adapters.map((adapter) => adapter.id)).toContain('astral');

    // The Astral block names the environment variable holding the token and
    // reports whether it is set, so that the operator can diagnose auth without
    // the value ever leaving the process. Both are metadata, not credentials.
    expect(body.astral.tokenEnvVar).toBe('ASTRAL_BRIDGE_HTTP_TOKEN');
    expect(typeof body.astral.tokenConfigured).toBe('boolean');
    expect(body.astral.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // No credential value or environment dump may appear. Checked by shape
    // rather than by the word "token", which legitimately names a variable.
    const serialized = JSON.stringify(body).toLowerCase();
    for (const forbidden of ['secret', 'password', 'apikey', 'api_key', 'cookie', 'bearer ']) {
      expect(serialized).not.toContain(forbidden);
    }
    // Nothing that looks like an opaque credential: a long unbroken run of
    // token-ish characters. The environment variable *name* is documented and
    // expected, so it is the one allowed match; anything else is a leak.
    const suspicious = (JSON.stringify(body).match(/"[A-Za-z0-9+/_-]{24,}"/g) ?? []).filter(
      (value) => value !== `"${body.astral.tokenEnvVar}"`,
    );
    expect(suspicious).toEqual([]);
  });
});

describe('API payload safety', () => {
  it('never includes process command lines or environment data', async () => {
    const serialized = JSON.stringify(await (await fetch(`${baseUrl}/api/state`)).json());
    expect(serialized).not.toContain('PATH=');
    expect(serialized).not.toContain('--token');

    // Skipped rather than asserted against a sentinel when the environment
    // does not name the user, so the check cannot silently become a no-op.
    const userName = process.env.USERNAME ?? process.env.USER ?? null;
    if (userName !== null && userName !== '') {
      expect(serialized).not.toContain(userName);
    }
  });
});

describe('HTTP surface', () => {
  it('rejects mutating methods', async () => {
    const response = await fetch(`${baseUrl}/api/state`, { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
  });

  it('returns a JSON 404 for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/nope`);
    expect(response.status).toBe(404);
    expect((await response.json()) as { error: string }).toEqual({ error: 'not_found' });
  });

  it('serves the frontend entry at the root', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(await response.text()).toContain('<div id="root">');
  });

  it('falls back to the entry document for client-side routes', async () => {
    const response = await fetch(`${baseUrl}/machine`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<div id="root">');
  });

  it('serves hashed assets as immutable', async () => {
    const response = await fetch(`${baseUrl}/assets/app.js`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('immutable');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('refuses to serve files outside the client root', async () => {
    for (const attempt of [
      '/../../package.json',
      '/..%2f..%2fpackage.json',
      '/assets/../../../config/local.json',
      '/assets/..%5c..%5cpackage.json',
    ]) {
      const response = await fetch(`${baseUrl}${attempt}`, { redirect: 'manual' });
      expect(response.status, attempt).not.toBe(200);
    }
  });
});

describe('runtime lifecycle', () => {
  it('releases both sampling timers on close', async () => {
    expect(runtime.aggregator.timerCount).toBe(2);
    await runtime.close();
    expect(runtime.aggregator.timerCount).toBe(0);
    // Re-open one for the afterEach hook to close harmlessly.
    await startRuntime();
  });
});
