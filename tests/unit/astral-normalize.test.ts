import { describe, expect, it } from 'vitest';

import {
  abbreviateHead,
  buildGitState,
  buildProjectCurrent,
  buildRepositoryRef,
  deriveProjectStatus,
  displayRoot,
  parsePorcelain,
  projectIdForRoot,
  repositoryName,
} from '../../src/server/adapters/astral/normalize.js';
import type { GitState, ProjectCurrent } from '../../src/shared/types/core.js';

describe('projectIdForRoot', () => {
  it('is stable for the same root', () => {
    expect(projectIdForRoot('D:\\work\\alpha')).toBe(projectIdForRoot('D:\\work\\alpha'));
  });

  it('ignores separator style, trailing slashes, and case', () => {
    const canonical = projectIdForRoot('D:\\work\\alpha');
    expect(projectIdForRoot('D:/work/alpha')).toBe(canonical);
    expect(projectIdForRoot('D:\\work\\alpha\\')).toBe(canonical);
    expect(projectIdForRoot('d:\\WORK\\Alpha')).toBe(canonical);
  });

  it('separates two worktrees of the same repository', () => {
    // The classic contamination case: same repo, same folder name, two roots.
    expect(projectIdForRoot('D:\\work\\repo')).not.toBe(
      projectIdForRoot('D:\\work\\worktrees\\repo'),
    );
  });

  it('separates identically named repositories in different parents', () => {
    expect(projectIdForRoot('D:\\a\\api')).not.toBe(projectIdForRoot('D:\\b\\api'));
  });

  it('carries no path detail, so it stays safe to expose', () => {
    expect(projectIdForRoot('D:\\secret\\place')).toMatch(/^prj_[0-9a-f]{16}$/);
  });
});

describe('repositoryName and displayRoot', () => {
  it('takes the basename from either path flavour', () => {
    expect(repositoryName('D:\\Documents\\Braniac')).toBe('Braniac');
    expect(repositoryName('/home/user/braniac/')).toBe('braniac');
  });

  it('shortens a deep root to its last two segments', () => {
    expect(displayRoot('D:\\Documents\\Codex\\Astral-Bridge')).toBe('…/Codex/Astral-Bridge');
  });

  it('leaves a shallow root intact', () => {
    expect(displayRoot('D:\\Braniac')).toBe('D:/Braniac');
  });

  it('builds a reference whose id does not depend on the display name', () => {
    const a = buildRepositoryRef('D:\\a\\api', 'ws_1');
    const b = buildRepositoryRef('D:\\b\\api', 'ws_2');
    expect(a.name).toBe(b.name);
    expect(a.projectId).not.toBe(b.projectId);
  });
});

describe('parsePorcelain', () => {
  it('reads a clean branch with no upstream', () => {
    const parsed = parsePorcelain('## feature/br-000-private-alpha', 5);
    expect(parsed).toMatchObject({
      branch: 'feature/br-000-private-alpha',
      upstream: null,
      ahead: null,
      behind: null,
      changedFiles: 0,
    });
  });

  it('reads branch and upstream', () => {
    const parsed = parsePorcelain('## main...origin/main', 5);
    expect(parsed.branch).toBe('main');
    expect(parsed.upstream).toBe('origin/main');
  });

  it('reads divergence in both directions', () => {
    const parsed = parsePorcelain('## main...origin/main [ahead 2, behind 3]', 5);
    expect(parsed.ahead).toBe(2);
    expect(parsed.behind).toBe(3);
    expect(parsed.branch).toBe('main');
    expect(parsed.upstream).toBe('origin/main');
  });

  it('reads a one-sided divergence', () => {
    expect(parsePorcelain('## main...origin/main [ahead 1]', 5).ahead).toBe(1);
    expect(parsePorcelain('## main...origin/main [behind 4]', 5).behind).toBe(4);
  });

  it('flags a detached HEAD instead of inventing a branch', () => {
    const parsed = parsePorcelain('## HEAD (no branch)', 5);
    expect(parsed.detached).toBe(true);
    expect(parsed.branch).toBeNull();
  });

  it('counts every change but bounds the sample', () => {
    const status = ['## main', ...Array.from({ length: 40 }, (_, i) => ` M src/f${i}.ts`)].join('\n');
    const parsed = parsePorcelain(status, 3);
    expect(parsed.changedFiles).toBe(40);
    expect(parsed.changedSample).toEqual(['src/f0.ts', 'src/f1.ts', 'src/f2.ts']);
  });

  it('keeps the destination of a rename', () => {
    const parsed = parsePorcelain('## main\nR  old.ts -> new.ts', 5);
    expect(parsed.changedSample).toEqual(['new.ts']);
  });

  it('handles untracked entries and CRLF', () => {
    const parsed = parsePorcelain('## main\r\n?? notes.md\r\n', 5);
    expect(parsed.changedFiles).toBe(1);
    expect(parsed.changedSample).toEqual(['notes.md']);
  });

  it('returns empty state for empty input rather than throwing', () => {
    expect(parsePorcelain('', 5).changedFiles).toBe(0);
  });
});

describe('buildGitState', () => {
  it('merges porcelain, resume, and change summary', () => {
    const git = buildGitState({
      status: '## feature/x...origin/feature/x [ahead 2]\n M a.ts',
      resume: { head: 'abc1234def', branch: 'stale-branch' },
      changes: { changed: true, changed_files: [' M a.ts'], additions: 9, deletions: 1 },
      sampleSize: 5,
    });

    expect(git).toMatchObject({
      branch: 'feature/x',
      upstream: 'origin/feature/x',
      ahead: 2,
      head: 'abc1234def',
      dirty: true,
      changedFiles: 1,
      additions: 9,
      deletions: 1,
    });
  });

  it('prefers the live worktree branch over the checkpoint branch', () => {
    const git = buildGitState({
      status: '## live-branch',
      resume: { branch: 'checkpoint-branch', head: 'aaa' },
      changes: null,
      sampleSize: 5,
    });
    expect(git.branch).toBe('live-branch');
  });

  it('falls back to the resume branch when no status is available', () => {
    const git = buildGitState({
      status: null,
      resume: { branch: 'checkpoint-branch', head: 'aaa' },
      changes: null,
      sampleSize: 5,
    });
    expect(git.branch).toBe('checkpoint-branch');
  });

  it('reports unavailable fields as null rather than inventing them', () => {
    const git = buildGitState({ status: null, resume: null, changes: null, sampleSize: 5 });
    expect(git).toMatchObject({
      branch: null,
      head: null,
      upstream: null,
      ahead: null,
      behind: null,
      dirty: null,
      changedFiles: null,
      additions: null,
      deletions: null,
    });
    expect(git.changedSample).toEqual([]);
  });

  it('derives cleanliness from the porcelain rather than a stale flag', () => {
    const git = buildGitState({
      status: '## main',
      resume: null,
      changes: { changed: true, changed_files: ['old.ts'] },
      sampleSize: 5,
    });
    expect(git.dirty).toBe(false);
  });
});

describe('buildProjectCurrent', () => {
  it('reads the accepted specification and slice', () => {
    const current = buildProjectCurrent({
      recovery_state: 'VALID',
      current_step: 'implementing',
      next_action: 'run tests',
      authority: { active_spec: 'docs/specs/x.md', active_slice: 'X-1' },
    });
    expect(current).toEqual({
      spec: 'docs/specs/x.md',
      slice: 'X-1',
      step: 'implementing',
      nextAction: 'run tests',
      recoveryState: 'VALID',
    });
  });

  it('falls back to the pointer fields when no active spec is set', () => {
    const current = buildProjectCurrent({
      authority: { current_pointer_spec: 'p.md', current_pointer_slice: 'P-1' },
    });
    expect(current.spec).toBe('p.md');
    expect(current.slice).toBe('P-1');
  });

  it('is all null when the source reported no recovery record', () => {
    expect(buildProjectCurrent(null)).toEqual({
      spec: null,
      slice: null,
      step: null,
      nextAction: null,
      recoveryState: null,
    });
  });
});

describe('deriveProjectStatus', () => {
  const git = (patch: Partial<GitState> = {}): GitState => ({
    branch: 'main',
    detached: false,
    head: 'abc',
    upstream: null,
    ahead: null,
    behind: null,
    dirty: false,
    changedFiles: 0,
    additions: null,
    deletions: null,
    changedSample: [],
    ...patch,
  });
  const current = (patch: Partial<ProjectCurrent> = {}): ProjectCurrent => ({
    spec: null,
    slice: null,
    step: null,
    nextAction: null,
    recoveryState: null,
    ...patch,
  });

  it('is offline when unreachable, whatever the cached data says', () => {
    expect(
      deriveProjectStatus({ reachable: false, stale: false, git: git(), current: current() }),
    ).toBe('offline');
  });

  it('is unknown when the last read aged out', () => {
    expect(
      deriveProjectStatus({ reachable: true, stale: true, git: git(), current: current() }),
    ).toBe('unknown');
  });

  it('is blocked when the source says so', () => {
    expect(
      deriveProjectStatus({
        reachable: true,
        stale: false,
        git: git(),
        current: current({ recoveryState: 'BLOCKED' }),
      }),
    ).toBe('blocked');
  });

  it('is active for a dirty worktree or a recorded slice', () => {
    expect(
      deriveProjectStatus({ reachable: true, stale: false, git: git({ dirty: true }), current: current() }),
    ).toBe('active');
    expect(
      deriveProjectStatus({
        reachable: true,
        stale: false,
        git: git(),
        current: current({ slice: 'X-1' }),
      }),
    ).toBe('active');
  });

  it('is idle when reachable and quiet', () => {
    expect(
      deriveProjectStatus({ reachable: true, stale: false, git: git(), current: current() }),
    ).toBe('idle');
  });

  it('is unknown, not idle, when no git information exists at all', () => {
    expect(
      deriveProjectStatus({
        reachable: true,
        stale: false,
        git: git({ branch: null, head: null }),
        current: current(),
      }),
    ).toBe('unknown');
  });
});

describe('abbreviateHead', () => {
  it('shortens a full SHA', () => {
    expect(abbreviateHead('a87fca5f37ec0cec94757254eb2910de741aa5dc')).toBe('a87fca5');
  });

  it('keeps null as null rather than a placeholder', () => {
    expect(abbreviateHead(null)).toBeNull();
  });
});
