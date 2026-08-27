import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRuntime, type BraniacRuntime } from '../../src/server/runtime.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import type { BraniacState, ProjectState } from '../../src/shared/types/core.js';
import { FakeAstral, twoRepositoryFixture } from '../fixtures/fake-astral.js';

/**
 * Astral state flowing through the one aggregator, the API, and SSE.
 *
 * The point of these is that adding a project source did not create a second
 * data path or slow the machine loop down.
 */

let astral: FakeAstral;
let runtime: BraniacRuntime;
let baseUrl: string;

async function start(astralOverrides: Partial<(typeof DEFAULT_CONFIG)['astral']> = {}) {
  const endpoint = await astral.listen();
  runtime = createRuntime({
    config: {
      ...DEFAULT_CONFIG,
      host: '127.0.0.1',
      port: 0,
      sampling: { ...DEFAULT_CONFIG.sampling, fastIntervalMs: 300, slowIntervalMs: 10_000 },
      adapters: { ...DEFAULT_CONFIG.adapters, astral: true },
      astral: {
        ...DEFAULT_CONFIG.astral,
        endpoint,
        refreshIntervalMs: 600,
        requestTimeoutMs: 3000,
        staleAfterMs: 5000,
        ...astralOverrides,
      },
    },
    version: 'test',
    configSource: 'test-defaults',
    clientRoot: path.join(process.cwd(), 'tests', 'fixtures', 'client'),
  });
  const address = await runtime.listen();
  baseUrl = `http://127.0.0.1:${address.port}`;
}

const getState = async (): Promise<BraniacState> =>
  (await (await fetch(`${baseUrl}/api/state`)).json()) as BraniacState;

async function waitForProjects(count: number, timeoutMs = 15_000): Promise<ProjectState[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await getState();
    if (state.projects.length >= count) return state.projects;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return (await getState()).projects;
}

beforeEach(() => {
  astral = new FakeAstral({ workspaces: twoRepositoryFixture(), defaultRoot: 'D:\\work\\alpha' });
});

afterEach(async () => {
  await runtime.close();
  await astral.close();
});

describe('projects through the API', () => {
  it('exposes both repositories on /api/state', async () => {
    await start();
    const projects = await waitForProjects(2);

    expect(projects).toHaveLength(2);
    expect(projects.map((p) => p.repository.name).sort()).toEqual(['alpha', 'beta']);
    expect(new Set(projects.map((p) => p.repository.projectId)).size).toBe(2);
  });

  it('exposes the same repositories on /api/projects', async () => {
    await start();
    await waitForProjects(2);

    const body = (await (await fetch(`${baseUrl}/api/projects`)).json()) as {
      projects: ProjectState[];
    };
    expect(body.projects).toHaveLength(2);
  });

  it('lists astral among the adapters with real health', async () => {
    await start();
    await waitForProjects(2);
    const state = await getState();

    const adapter = state.adapters.find((entry) => entry.id === 'astral');
    expect(adapter).toMatchObject({ status: 'healthy', required: false });
    expect(adapter?.detail).toContain('0.31.0');
  });

  it('never leaks a token through any payload', async () => {
    astral.update({ token: 'super-secret-token-value-not-in-payloads' });
    await start();
    // Give the adapter a couple of failing sweeps.
    await new Promise((resolve) => setTimeout(resolve, 1500));

    for (const route of ['/api/state', '/api/projects', '/api/config', '/api/health']) {
      const text = await (await fetch(`${baseUrl}${route}`)).text();
      expect(text, route).not.toContain('super-secret-token-value-not-in-payloads');
    }
  });

  it('records project transitions as bounded activity, not per-sweep noise', async () => {
    await start();
    await waitForProjects(2);
    // Several sweeps pass with nothing changing.
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const state = await getState();
    const connected = state.activity.filter((event) => event.kind === 'project.connected');
    expect(connected).toHaveLength(2);
    expect(state.activity.filter((e) => e.kind.startsWith('project.')).length).toBeLessThanOrEqual(4);
  });

  it('detects a real repository state change without a client request', async () => {
    await start();
    await waitForProjects(2);

    astral.setWorkspace('D:\\work\\alpha', {
      gitStatus: '## main...origin/main\n M src/changed.ts',
      changedFiles: [' M src/changed.ts'],
    });

    const deadline = Date.now() + 12_000;
    let dirtyEvent = false;
    while (Date.now() < deadline && !dirtyEvent) {
      const state = await getState();
      dirtyEvent = state.activity.some((event) => event.kind === 'project.dirty');
      if (!dirtyEvent) await new Promise((resolve) => setTimeout(resolve, 150));
    }

    expect(dirtyEvent).toBe(true);
    const alpha = (await getState()).projects.find((p) => p.repository.name === 'alpha');
    expect(alpha?.git.dirty).toBe(true);
  });
});

describe('aggregator isolation', () => {
  it('keeps machine telemetry on cadence while Astral is slow', async () => {
    // Astral answers far slower than the 300ms machine loop.
    astral.update({ latencyMs: 800 });
    await start({ refreshIntervalMs: 600, requestTimeoutMs: 8000 });

    const first = await getState();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const second = await getState();

    // ~8 fast samples should have landed regardless of Astral's latency.
    const sampled = second.runtime.sampleCount - first.runtime.sampleCount;
    expect(sampled).toBeGreaterThanOrEqual(4);
    expect(second.system?.metrics.find((m) => m.id === 'memory.physical')?.available).toBe(true);
  });

  it('stays healthy and fully usable when Astral is absent', async () => {
    astral.down = true;
    await start();
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const state = await getState();
    // The whole point: no Astral must not degrade Braniac itself.
    expect(state.runtime.status).toBe('healthy');
    expect(state.system?.metrics.find((m) => m.id === 'cpu.usage')).toBeDefined();
    expect(state.adapters.find((a) => a.id === 'system')?.status).toBe('healthy');
    expect(state.adapters.find((a) => a.id === 'astral')?.status).toBe('offline');

    // An optional source going offline is a warning, never critical.
    const item = state.attention.find((entry) => entry.id === 'adapter.astral.offline');
    expect(item?.severity).toBe('warning');
  });

  it('recovers projects after an outage without restarting Braniac', async () => {
    await start();
    await waitForProjects(2);

    astral.down = true;
    const deadline = Date.now() + 12_000;
    let offline = false;
    while (Date.now() < deadline && !offline) {
      offline = (await getState()).adapters.find((a) => a.id === 'astral')?.status === 'offline';
      if (!offline) await new Promise((resolve) => setTimeout(resolve, 150));
    }
    expect(offline).toBe(true);

    astral.down = false;
    const recoverBy = Date.now() + 12_000;
    let healthy = false;
    while (Date.now() < recoverBy && !healthy) {
      healthy = (await getState()).adapters.find((a) => a.id === 'astral')?.status === 'healthy';
      if (!healthy) await new Promise((resolve) => setTimeout(resolve, 150));
    }

    expect(healthy).toBe(true);
    expect((await getState()).projects).toHaveLength(2);
  });

  it('does not accumulate timers, listeners, or duplicate events across recovery cycles', async () => {
    await start({ refreshIntervalMs: 400 });
    await waitForProjects(2);

    const baselineTimers = runtime.aggregator.timerCount;
    const baselineListeners = runtime.server.listenerCount('request');

    // Three full outage/recovery cycles.
    for (let cycle = 0; cycle < 3; cycle += 1) {
      astral.down = true;
      await new Promise((resolve) => setTimeout(resolve, 900));
      astral.down = false;
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    await waitForProjects(2);

    expect(runtime.aggregator.timerCount).toBe(baselineTimers);
    expect(runtime.server.listenerCount('request')).toBe(baselineListeners);

    const state = await getState();
    // Each cycle is one degrade and one recover per repository at most; the log
    // must not carry a burst per sweep.
    const degraded = state.activity.filter((e) => e.kind === 'project.degraded').length;
    const recovered = state.activity.filter((e) => e.kind === 'project.recovered').length;
    expect(degraded).toBeLessThanOrEqual(8);
    expect(recovered).toBeLessThanOrEqual(8);
    expect(state.activity.length).toBeLessThanOrEqual(DEFAULT_CONFIG.sampling.activityLimit);

    // And the source ends healthy rather than stuck in a degraded state.
    expect(state.adapters.find((a) => a.id === 'astral')?.status).toBe('healthy');
  });

  it('adds exactly one timer for the project source', async () => {
    await start();
    // fast + deep + astral, and no more however long it runs.
    expect(runtime.aggregator.timerCount).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(runtime.aggregator.timerCount).toBe(3);

    await runtime.close();
    expect(runtime.aggregator.timerCount).toBe(0);
    await start();
  });
});

describe('project registry', () => {
  /** Start with a registry naming one reachable and one unknown project. */
  async function startWithRegistry() {
    const endpoint = await astral.listen();
    runtime = createRuntime({
      config: {
        ...DEFAULT_CONFIG,
        host: '127.0.0.1',
        port: 0,
        sampling: { ...DEFAULT_CONFIG.sampling, fastIntervalMs: 300, slowIntervalMs: 10_000 },
        adapters: { ...DEFAULT_CONFIG.adapters, astral: true },
        astral: { ...DEFAULT_CONFIG.astral, endpoint, refreshIntervalMs: 500, staleAfterMs: 5000 },
        projects: [
          { root: 'D:\\work\\alpha', label: 'Alpha' },
          { root: 'D:\\work\\ghost', label: 'Ghost' },
        ],
      },
      version: 'test',
      configSource: 'test-defaults',
      clientRoot: null,
    });
    const address = await runtime.listen();
    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  it('merges registered and discovered projects with correct provenance', async () => {
    await startWithRegistry();
    const projects = await waitForProjects(3);

    const byName = new Map(projects.map((p) => [p.repository.name, p]));
    // alpha is in both lists, beta only in Astral, ghost only in the registry.
    expect(byName.get('Alpha')?.origin).toBe('both');
    expect(byName.get('beta')?.origin).toBe('discovered');
    expect(byName.get('Ghost')?.origin).toBe('registered');

    expect(byName.get('Alpha')?.registry).toMatchObject({ authoritative: false });
    expect(byName.get('beta')?.registry).toBeNull();
  });

  it('keeps registered projects listed when the source goes offline', async () => {
    await startWithRegistry();
    await waitForProjects(3);

    astral.down = true;
    const deadline = Date.now() + 12_000;
    let offline = false;
    while (Date.now() < deadline && !offline) {
      offline = (await getState()).adapters.find((a) => a.id === 'astral')?.status === 'offline';
      if (!offline) await new Promise((resolve) => setTimeout(resolve, 150));
    }
    expect(offline).toBe(true);

    const state = await getState();
    // The registry still names its projects; nothing silently disappeared.
    const names = state.projects.map((p) => p.repository.name);
    expect(names).toContain('Alpha');
    expect(names).toContain('Ghost');
    expect(state.projects.find((p) => p.repository.name === 'Ghost')?.reachable).toBe(false);
    // And the machine views are untouched by any of it.
    expect(state.runtime.status).toBe('healthy');
  });

  it('never fabricates state for a project it cannot read', async () => {
    await startWithRegistry();
    const projects = await waitForProjects(3);
    const ghost = projects.find((p) => p.repository.name === 'Ghost');

    expect(ghost?.git.branch).toBeNull();
    expect(ghost?.git.head).toBeNull();
    expect(ghost?.git.dirty).toBeNull();
    expect(ghost?.source.freshness).toBe('offline');
    expect(ghost?.status).toBe('offline');
  });

  it('isolates the state of every project in the merged list', async () => {
    await startWithRegistry();
    const projects = await waitForProjects(3);

    const ids = projects.map((p) => p.repository.projectId);
    expect(new Set(ids).size).toBe(ids.length);

    const alpha = projects.find((p) => p.repository.name === 'Alpha');
    const beta = projects.find((p) => p.repository.name === 'beta');
    expect(alpha?.git.head).not.toBe(beta?.git.head);
    expect(alpha?.git.branch).not.toBe(beta?.git.branch);
    expect(beta?.current.slice).toBe('BETA-1');
    expect(alpha?.current.slice).toBeNull();
  });
});

describe('projects over SSE', () => {
  it('pushes project state to an attached browser without a request', async () => {
    await start();
    await waitForProjects(2);

    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let frameWithProjects: BraniacState | null = null;

    const deadline = Date.now() + 10_000;
    while (frameWithProjects === null && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const chunk = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (!chunk.startsWith('event: state')) continue;
        const parsed = JSON.parse(chunk.slice(chunk.indexOf('data: ') + 6)) as BraniacState;
        if (parsed.projects.length >= 2) frameWithProjects = parsed;
      }
    }
    await reader.cancel();
    controller.abort();

    expect(frameWithProjects).not.toBeNull();
    expect(frameWithProjects?.projects.map((p) => p.repository.name).sort()).toEqual([
      'alpha',
      'beta',
    ]);
  });
});
