import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AstralAdapter } from '../../src/server/adapters/astral/index.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import { FakeAstral, twoRepositoryFixture } from '../fixtures/fake-astral.js';

/**
 * The adapter driven through its real client against a stand-in Astral.
 *
 * These cover the shapes a live runtime produces plus the failure modes that
 * are impractical to trigger against the real one on demand: outage mid-run,
 * malformed replies, per-repository failure, and recovery.
 */

let astral: FakeAstral;
let endpoint: string;

function makeAdapter(overrides: Partial<(typeof DEFAULT_CONFIG)['astral']> = {}) {
  return new AstralAdapter({
    enabled: true,
    config: {
      ...DEFAULT_CONFIG.astral,
      endpoint,
      refreshIntervalMs: 1000,
      requestTimeoutMs: 3000,
      staleAfterMs: 5000,
      ...overrides,
    },
    token: null,
  });
}

beforeEach(async () => {
  astral = new FakeAstral({ workspaces: twoRepositoryFixture(), defaultRoot: 'D:\\work\\alpha' });
  endpoint = await astral.listen();
});

afterEach(async () => {
  await astral.close();
});

describe('healthy Astral', () => {
  it('reports both repositories with isolated state', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    const projects = adapter.buildProjects(Date.now());

    expect(projects).toHaveLength(2);
    const alpha = projects.find((p) => p.repository.name === 'alpha');
    const beta = projects.find((p) => p.repository.name === 'beta');

    expect(alpha?.git).toMatchObject({ branch: 'main', head: '1'.repeat(40), dirty: false });
    expect(beta?.git).toMatchObject({
      branch: 'feature/x',
      head: '2'.repeat(40),
      ahead: 2,
      behind: 1,
      dirty: true,
      changedFiles: 2,
      additions: 12,
      deletions: 3,
    });

    // No field of one repository may appear on the other.
    expect(alpha?.repository.projectId).not.toBe(beta?.repository.projectId);
    expect(alpha?.git.head).not.toBe(beta?.git.head);
    expect(alpha?.current.slice).toBeNull();
    expect(beta?.current.slice).toBe('BETA-1');
  });

  it('marks only the runtime default workspace as selected', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    const projects = adapter.buildProjects(Date.now());
    expect(projects.filter((project) => project.selected)).toHaveLength(1);
    expect(projects.find((project) => project.selected)?.repository.name).toBe('alpha');
  });

  it('reports adapter health with the Astral version', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    const health = adapter.health(Date.now());

    expect(health).toMatchObject({ id: 'astral', status: 'healthy', freshness: 'live', required: false });
    expect(health.detail).toContain('0.31.0');
    expect(health.detail).toContain('2 workspace');
  });

  it('suppresses overlapping sweeps instead of stacking them', async () => {
    const adapter = makeAdapter();
    astral.update({ latencyMs: 60 });

    await Promise.all([adapter.refresh(), adapter.refresh(), adapter.refresh()]);
    expect(adapter.sweepCount).toBe(1);
    expect(adapter.isRefreshing).toBe(false);
  });

  it('bounds how many repositories it will track', async () => {
    astral.update({
      workspaces: Array.from({ length: 20 }, (_, index) => ({
        root: `D:\\work\\r${index}`,
        workspaceId: `ws_${index}`,
        gitStatus: '## main',
      })),
    });
    const adapter = makeAdapter({ maxProjects: 3 });
    await adapter.refresh();
    expect(adapter.buildProjects(Date.now())).toHaveLength(3);
  });
});

describe('degraded and offline Astral', () => {
  it('keeps the last known projects and marks them offline during an outage', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    expect(adapter.buildProjects(Date.now())).toHaveLength(2);

    astral.down = true;
    await adapter.refresh();

    const projects = adapter.buildProjects(Date.now());
    // The rows survive, but nothing pretends they are live.
    expect(projects).toHaveLength(2);
    for (const project of projects) {
      expect(project.status).toBe('offline');
      expect(project.source.freshness).toBe('offline');
    }
    expect(adapter.health(Date.now())).toMatchObject({ status: 'offline', required: false });
  });

  it('recovers automatically once Astral returns', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    astral.down = true;
    await adapter.refresh();
    expect(adapter.health(Date.now()).status).toBe('offline');

    astral.down = false;
    await adapter.refresh();

    const health = adapter.health(Date.now());
    expect(health.status).toBe('healthy');
    expect(health.freshness).toBe('live');
    expect(adapter.buildProjects(Date.now())[0]?.source.freshness).toBe('live');
  });

  it('never throws when Astral was never reachable', async () => {
    const adapter = new AstralAdapter({
      enabled: true,
      config: { ...DEFAULT_CONFIG.astral, endpoint: 'http://127.0.0.1:1', requestTimeoutMs: 1500 },
      token: null,
    });

    await expect(adapter.refresh()).resolves.toBeUndefined();
    expect(adapter.buildProjects(Date.now())).toEqual([]);
    expect(adapter.health(Date.now()).status).toBe('offline');
  });

  it('survives malformed replies and reports degraded, not offline', async () => {
    const adapter = makeAdapter();
    astral.malformed = true;
    await expect(adapter.refresh()).resolves.toBeUndefined();

    // The runtime still answers /healthz, so it is reachable but its tool
    // surface is unusable — a different condition from Astral being absent.
    const health = adapter.health(Date.now());
    expect(health.status).toBe('degraded');
    expect(adapter.buildProjects(Date.now()).every((p) => p.note !== null)).toBe(true);

    astral.malformed = false;
    await adapter.refresh();
    expect(adapter.health(Date.now()).status).toBe('healthy');
  });

  it('degrades one repository without losing the other', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();

    astral.setWorkspace('D:\\work\\beta', { failOpen: true });
    await adapter.refresh();

    const projects = adapter.buildProjects(Date.now());
    const alpha = projects.find((p) => p.repository.name === 'alpha');
    const beta = projects.find((p) => p.repository.name === 'beta');

    expect(alpha?.status).not.toBe('offline');
    expect(alpha?.git.branch).toBe('main');
    expect(beta?.note).toBeTruthy();
    expect(adapter.health(Date.now()).status).toBe('degraded');
  });

  it('drops a repository the source stops reporting', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();
    astral.removeWorkspace('D:\\work\\beta');
    await adapter.refresh();

    const projects = adapter.buildProjects(Date.now());
    expect(projects).toHaveLength(1);
    expect(projects[0]?.repository.name).toBe('alpha');
  });

  it('marks project state stale once the last sweep ages out', async () => {
    const adapter = makeAdapter({ staleAfterMs: 1000 });
    await adapter.refresh();

    const sweptAt = Date.now();
    expect(adapter.buildProjects(sweptAt)[0]?.source.freshness).toBe('live');

    const later = adapter.buildProjects(sweptAt + 5000);
    expect(later[0]?.source.freshness).toBe('stale');
    expect(later[0]?.status).toBe('unknown');
    expect(adapter.health(sweptAt + 5000).status).toBe('degraded');
  });

  it('does not claim the runtime is absent before the first sweep', async () => {
    // Regression: a freshly started Braniac reported "No Astral runtime at
    // <endpoint>" before it had contacted anything.
    const adapter = makeAdapter();
    const health = adapter.health(Date.now());

    expect(health).toMatchObject({ status: 'unconfigured', freshness: 'unknown' });
    expect(health.detail).toContain('Contacting');
    expect(health.detail).not.toContain('No Astral runtime');
    expect(health.lastError).toBeNull();

    await adapter.refresh();
    expect(adapter.health(Date.now()).detail).not.toContain('Contacting');
  });

  it('reports nothing at all when disabled', async () => {
    const adapter = new AstralAdapter({
      enabled: false,
      config: { ...DEFAULT_CONFIG.astral, endpoint },
      token: null,
    });
    await adapter.refresh();

    expect(adapter.buildProjects(Date.now())).toEqual([]);
    expect(adapter.health(Date.now())).toMatchObject({ status: 'disabled', freshness: 'disabled' });
  });
});

describe('authenticated Astral', () => {
  it('authenticates with the supplied token', async () => {
    astral.update({ token: 'a-token-that-is-long-enough-for-astral' });
    const adapter = new AstralAdapter({
      enabled: true,
      config: { ...DEFAULT_CONFIG.astral, endpoint, requestTimeoutMs: 3000 },
      token: 'a-token-that-is-long-enough-for-astral',
    });

    await adapter.refresh();
    expect(adapter.health(Date.now()).status).toBe('healthy');
  });

  it('reports an actionable error when the token is missing', async () => {
    astral.update({ token: 'a-token-that-is-long-enough-for-astral' });
    const adapter = makeAdapter();
    await adapter.refresh();

    const health = adapter.health(Date.now());
    expect(health.status).toBe('offline');
    expect(health.lastError).toContain('token');
    // The message must name the mechanism, never a value.
    expect(health.lastError).not.toContain('a-token-that-is-long-enough');

    // An Astral that rejects auth is a different problem from one that is not
    // running, and the detail must say which so the fix is obvious.
    expect(health.detail).toContain('requires a token');
    expect(health.detail).toContain('ASTRAL_BRIDGE_HTTP_TOKEN');
    expect(health.detail).not.toContain('No Astral runtime');
  });
});

describe('read-only boundary', () => {
  it('only ever calls read tools', async () => {
    const adapter = makeAdapter();
    await adapter.refresh();

    expect(astral.calls.length).toBeGreaterThan(0);
    const forbidden = /commit|push|stage|unstage|write|edit|handoff|process|branch_create|reset/i;
    for (const call of astral.calls) {
      expect(call, `unexpected tool call: ${call}`).not.toMatch(forbidden);
    }
    expect([...new Set(astral.calls)].sort()).toEqual([
      'astral_resume',
      'open_workspace',
      'show_changes',
    ]);
  });
});
