import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AstralAdapter } from '../../src/server/adapters/astral/index.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import type { ProjectState } from '../../src/shared/types/core.js';
import { FakeAstral, repositoryShapeFixture } from '../fixtures/fake-astral.js';

/**
 * The repository shapes BR-000A never met.
 *
 * Each one has a specific wrong answer that is easy to give by accident —
 * "clean" for a directory that is not a repository, "0 ahead" for a branch with
 * no upstream, a branch name for a detached HEAD. These assert the honest
 * answer, which is that the field is unavailable.
 */

let astral: FakeAstral;
let adapter: AstralAdapter;

async function projectsByName(): Promise<Map<string, ProjectState>> {
  await adapter.refresh();
  return new Map(
    adapter.buildProjects(Date.now()).map((project) => [project.repository.name, project]),
  );
}

beforeEach(async () => {
  astral = new FakeAstral({ workspaces: repositoryShapeFixture() });
  const endpoint = await astral.listen();
  adapter = new AstralAdapter({
    enabled: true,
    config: { ...DEFAULT_CONFIG.astral, endpoint, requestTimeoutMs: 4000 },
    token: null,
  });
});

afterEach(async () => {
  await astral.close();
});

describe('repository with no Git', () => {
  it('reports Git state as unavailable rather than clean', async () => {
    const nogit = (await projectsByName()).get('nogit');

    expect(nogit).toBeDefined();
    expect(nogit?.git.branch).toBeNull();
    expect(nogit?.git.head).toBeNull();
    // The trap: a directory with no repository is not a clean repository.
    expect(nogit?.git.dirty).toBeNull();
    expect(nogit?.git.changedFiles).toBeNull();
    expect(nogit?.git.detached).toBe(false);
  });

  it('is still listed and still reachable', async () => {
    const nogit = (await projectsByName()).get('nogit');
    // Astral could read the workspace; there is simply no Git in it.
    expect(nogit?.reachable).toBe(true);
    expect(nogit?.status).toBe('unknown');
  });
});

describe('repository with no current pointer', () => {
  it('reports no current work rather than inventing any', async () => {
    const project = (await projectsByName()).get('nopointer');

    expect(project?.current.spec).toBeNull();
    expect(project?.current.slice).toBeNull();
    expect(project?.current.step).toBeNull();
    expect(project?.current.nextAction).toBeNull();
  });

  it('keeps its Git state valid', async () => {
    const project = (await projectsByName()).get('nopointer');
    expect(project?.git.branch).toBe('main');
    expect(project?.git.upstream).toBe('origin/main');
    expect(project?.git.head).toBe('3'.repeat(40));
  });
});

describe('repository with a detached HEAD', () => {
  it('reports detached with an exact HEAD and no invented branch', async () => {
    const project = (await projectsByName()).get('detached');

    expect(project?.git.detached).toBe(true);
    expect(project?.git.branch).toBeNull();
    expect(project?.git.head).toBe('4'.repeat(40));
  });

  it('is not mistaken for an unreadable repository', async () => {
    const project = (await projectsByName()).get('detached');
    expect(project?.reachable).toBe(true);
    // A commit is known, so this is a readable repository in a valid state.
    expect(project?.status).not.toBe('offline');
  });
});

describe('repository with no upstream', () => {
  it('reports ahead and behind as unavailable, never zero', async () => {
    const project = (await projectsByName()).get('noupstream');

    expect(project?.git.branch).toBe('solo-branch');
    expect(project?.git.upstream).toBeNull();
    // The trap: "0 ahead, 0 behind" asserts parity with a branch that does not
    // exist. Unavailable is the only truthful answer.
    expect(project?.git.ahead).toBeNull();
    expect(project?.git.behind).toBeNull();
  });
});

describe('shape isolation', () => {
  it('gives every shape a distinct identity and no shared fields', async () => {
    const byName = await projectsByName();
    expect(byName.size).toBe(4);

    const ids = [...byName.values()].map((p) => p.repository.projectId);
    expect(new Set(ids).size).toBe(4);

    // The detached repository's HEAD must not appear on any other project.
    const detachedHead = byName.get('detached')?.git.head;
    const others = [...byName.values()].filter((p) => p.repository.name !== 'detached');
    expect(others.every((p) => p.git.head !== detachedHead)).toBe(true);

    // The no-upstream branch must not leak onto the no-pointer repository.
    expect(byName.get('nopointer')?.git.branch).toBe('main');
    expect(byName.get('noupstream')?.git.branch).toBe('solo-branch');
  });

  it('keeps one broken shape from degrading the others', async () => {
    astral.setWorkspace('D:\\shapes\\detached', { failOpen: true });
    const byName = await projectsByName();

    expect(byName.get('detached')?.note).toBeTruthy();
    // Everything else still reports its own truthful state.
    expect(byName.get('nopointer')?.git.branch).toBe('main');
    expect(byName.get('noupstream')?.git.upstream).toBeNull();
    expect(byName.get('nogit')?.git.dirty).toBeNull();
  });
});
