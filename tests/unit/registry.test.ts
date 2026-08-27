import { describe, expect, it } from 'vitest';

import { ConfigRegistrySource } from '../../src/server/registry/config-source.js';
import { ProjectRegistry } from '../../src/server/registry/registry.js';
import { projectIdForRoot } from '../../src/server/adapters/astral/normalize.js';
import type { ProjectState, RegistryEntry } from '../../src/shared/types/core.js';
import type { RegistrySource } from '../../src/server/registry/source.js';

const NOW = Date.parse('2026-08-27T12:00:00.000Z');

function discovered(root: string, patch: Partial<ProjectState> = {}): ProjectState {
  return {
    repository: {
      projectId: projectIdForRoot(root),
      workspaceId: 'ws_x',
      name: root.split(/[\\/]/).pop() ?? root,
      root,
      rootDisplay: root,
    },
    git: {
      branch: 'main',
      detached: false,
      head: 'abc1234',
      upstream: null,
      ahead: null,
      behind: null,
      dirty: false,
      changedFiles: 0,
      additions: null,
      deletions: null,
      changedSample: [],
    },
    current: { spec: null, slice: null, step: null, nextAction: null, recoveryState: null },
    status: 'idle',
    origin: 'discovered',
    reachable: true,
    registry: null,
    selected: false,
    note: null,
    source: {
      adapterId: 'astral',
      origin: 'astral:mcp',
      collectedAt: new Date(NOW).toISOString(),
      freshness: 'live',
      ageMs: 0,
      note: null,
    },
    ...patch,
  };
}

/** A registry source that fails, to prove the dashboard survives it. */
class BrokenSource implements RegistrySource {
  readonly id = 'broken';
  readonly label = 'Broken';
  readonly authoritative = false;
  attribution() {
    return { sourceId: this.id, label: this.label, authoritative: this.authoritative };
  }
  async list(): Promise<RegistryEntry[]> {
    throw new Error('registry unavailable');
  }
}

describe('ConfigRegistrySource', () => {
  it('is explicitly non-authoritative', async () => {
    const source = new ConfigRegistrySource([]);
    expect(source.authoritative).toBe(false);
    expect(source.attribution()).toMatchObject({ sourceId: 'config', authoritative: false });
  });

  it('derives identity from the root, not the label', async () => {
    const entries = await new ConfigRegistrySource([
      { root: 'D:\\work\\alpha', label: 'Alpha' },
    ]).list();
    expect(entries[0]?.projectId).toBe(projectIdForRoot('D:\\work\\alpha'));
    expect(entries[0]?.label).toBe('Alpha');
  });

  it('treats separator style and trailing slashes as the same project', async () => {
    const entries = await new ConfigRegistrySource([
      { root: 'D:\\work\\alpha', label: 'First' },
      { root: 'D:/work/alpha/', label: 'Duplicate' },
    ]).list();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.label).toBe('First');
  });

  it('keeps identically named projects in different parents apart', async () => {
    const entries = await new ConfigRegistrySource([
      { root: 'D:\\a\\api' },
      { root: 'D:\\b\\api' },
    ]).list();
    expect(entries).toHaveLength(2);
    expect(entries[0]?.projectId).not.toBe(entries[1]?.projectId);
  });

  it('skips blank roots and normalizes a blank label to null', async () => {
    const entries = await new ConfigRegistrySource([
      { root: '   ' },
      { root: 'D:\\work\\beta', label: '  ' },
    ]).list();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.label).toBeNull();
  });
});

describe('ProjectRegistry reconciliation', () => {
  const source = () =>
    new ConfigRegistrySource([
      { root: 'D:\\work\\alpha', label: 'Alpha' },
      { root: 'D:\\work\\ghost', label: 'Ghost' },
    ]);

  it('marks a project both sides know about as "both"', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const merged = registry.reconcile([discovered('D:\\work\\alpha')], NOW);
    const alpha = merged.find((p) => p.repository.root === 'D:\\work\\alpha');

    expect(alpha?.origin).toBe('both');
    expect(alpha?.reachable).toBe(true);
    expect(alpha?.registry).toMatchObject({ sourceId: 'config', authoritative: false });
    // The operator's own name wins over the directory basename.
    expect(alpha?.repository.name).toBe('Alpha');
  });

  it('keeps a registered but unreadable project visible instead of dropping it', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const merged = registry.reconcile([discovered('D:\\work\\alpha')], NOW);
    const ghost = merged.find((p) => p.repository.name === 'Ghost');

    expect(ghost).toBeDefined();
    expect(ghost?.origin).toBe('registered');
    expect(ghost?.reachable).toBe(false);
    expect(ghost?.status).toBe('offline');
    expect(ghost?.source.freshness).toBe('offline');
    expect(ghost?.note).toContain('no project source');
  });

  it('invents no Git state for an unreadable project', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const ghost = registry.reconcile([], NOW).find((p) => p.repository.name === 'Ghost');

    expect(ghost?.git).toMatchObject({
      branch: null,
      head: null,
      upstream: null,
      ahead: null,
      behind: null,
      dirty: null,
      changedFiles: null,
    });
    expect(ghost?.current).toMatchObject({ spec: null, slice: null, recoveryState: null });
  });

  it('lists every registered project when nothing is readable at all', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    // The Astral-offline case: the registry is the only thing left.
    const merged = registry.reconcile([], NOW);
    expect(merged).toHaveLength(2);
    expect(merged.every((project) => project.origin === 'registered')).toBe(true);
    expect(merged.every((project) => !project.reachable)).toBe(true);
  });

  it('passes through a discovered project the registry does not name', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const merged = registry.reconcile([discovered('D:\\elsewhere\\gamma')], NOW);
    const gamma = merged.find((p) => p.repository.root === 'D:\\elsewhere\\gamma');

    expect(gamma?.origin).toBe('discovered');
    expect(gamma?.registry).toBeNull();
    expect(gamma?.repository.name).toBe('gamma');
  });

  it('reports an offline discovered project as unreachable', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const merged = registry.reconcile(
      [discovered('D:\\work\\alpha', { status: 'offline' })],
      NOW,
    );
    expect(merged.find((p) => p.repository.name === 'Alpha')?.reachable).toBe(false);
  });

  it('does not leak one project’s state onto another', async () => {
    const registry = new ProjectRegistry(source());
    await registry.refresh();

    const merged = registry.reconcile(
      [
        discovered('D:\\work\\alpha', {
          git: { ...discovered('D:\\work\\alpha').git, branch: 'feature/a', head: 'aaaaaaa' },
        }),
        discovered('D:\\elsewhere\\gamma', {
          git: { ...discovered('D:\\elsewhere\\gamma').git, branch: 'feature/g', head: 'ggggggg' },
        }),
      ],
      NOW,
    );

    const alpha = merged.find((p) => p.repository.name === 'Alpha');
    const gamma = merged.find((p) => p.repository.name === 'gamma');
    expect(alpha?.git.branch).toBe('feature/a');
    expect(gamma?.git.branch).toBe('feature/g');
    expect(alpha?.repository.projectId).not.toBe(gamma?.repository.projectId);
    // Ghost is registered-only and must not have picked up either one's data.
    expect(merged.find((p) => p.repository.name === 'Ghost')?.git.branch).toBeNull();
  });

  it('survives a registry source that throws', async () => {
    const registry = new ProjectRegistry(new BrokenSource());
    await expect(registry.refresh()).resolves.toBeUndefined();

    expect(registry.size).toBe(0);
    expect(registry.error).not.toBeNull();
    // Live projects still come through: a broken registry is not fatal.
    const merged = registry.reconcile([discovered('D:\\work\\alpha')], NOW);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.origin).toBe('discovered');
  });

  it('reports nothing when neither side has anything', async () => {
    const registry = new ProjectRegistry(new ConfigRegistrySource([]));
    await registry.refresh();
    expect(registry.reconcile([], NOW)).toEqual([]);
  });
});
