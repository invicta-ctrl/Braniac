import { describe, expect, it } from 'vitest';

import { ProjectTransitionTracker } from '../../src/server/state/project-events.js';
import type { ProjectState } from '../../src/shared/types/core.js';

function project(patch: {
  id?: string;
  name?: string;
  branch?: string | null;
  head?: string | null;
  dirty?: boolean | null;
  changedFiles?: number | null;
  slice?: string | null;
  status?: ProjectState['status'];
} = {}): ProjectState {
  return {
    repository: {
      projectId: patch.id ?? 'prj_a',
      workspaceId: 'ws_a',
      name: patch.name ?? 'Alpha',
      root: 'D:\\work\\alpha',
      rootDisplay: '…/work/alpha',
    },
    git: {
      branch: patch.branch ?? 'main',
      detached: false,
      head: patch.head ?? '1111111',
      upstream: null,
      ahead: null,
      behind: null,
      dirty: patch.dirty ?? false,
      changedFiles: patch.changedFiles ?? 0,
      additions: null,
      deletions: null,
      changedSample: [],
    },
    current: {
      spec: null,
      slice: patch.slice ?? null,
      step: null,
      nextAction: null,
      recoveryState: null,
    },
    status: patch.status ?? 'idle',
    origin: 'discovered',
    reachable: (patch.status ?? 'idle') !== 'offline',
    registry: null,
    selected: false,
    note: null,
    source: {
      adapterId: 'astral',
      origin: 'astral:mcp',
      collectedAt: new Date(0).toISOString(),
      freshness: 'live',
      ageMs: 0,
      note: null,
    },
  };
}

describe('ProjectTransitionTracker', () => {
  it('announces a first sighting once, not field by field', () => {
    const tracker = new ProjectTransitionTracker();
    const events = tracker.reconcile([project({ dirty: true, changedFiles: 3 })]);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'project.connected', severity: 'info' });
    expect(events[0]?.detail).toContain('main');
  });

  it('emits nothing when a sweep repeats unchanged', () => {
    // The sweep runs continuously; an unchanged repository must be silent.
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project()]);
    expect(tracker.reconcile([project()])).toEqual([]);
    expect(tracker.reconcile([project()])).toEqual([]);
  });

  it('reports a branch switch', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ branch: 'main' })]);
    const events = tracker.reconcile([project({ branch: 'feature/x', head: '2222222' })]);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'project.branch_changed' });
    expect(events[0]?.detail).toBe('main → feature/x');
  });

  it('reports a moved HEAD only when the branch stayed put', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ head: '1111111' })]);
    const events = tracker.reconcile([project({ head: '3333333' })]);

    expect(events.map((event) => event.kind)).toEqual(['project.head_changed']);
    expect(events[0]?.detail).toBe('1111111 → 3333333');
  });

  it('reports dirty and clean transitions with a real count', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ dirty: false })]);

    const dirty = tracker.reconcile([project({ dirty: true, changedFiles: 4 })]);
    expect(dirty[0]).toMatchObject({ kind: 'project.dirty' });
    expect(dirty[0]?.detail).toBe('4 changed files.');

    const clean = tracker.reconcile([project({ dirty: false })]);
    expect(clean[0]).toMatchObject({ kind: 'project.clean' });
  });

  it('does not report a dirty transition when cleanliness is unknown', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ dirty: false })]);
    const events = tracker.reconcile([project({ dirty: null })]);
    expect(events.some((event) => event.kind.startsWith('project.dirty'))).toBe(false);
  });

  it('reports a slice change', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ slice: null })]);
    const events = tracker.reconcile([project({ slice: 'S-2' })]);
    expect(events[0]).toMatchObject({ kind: 'project.slice_changed', detail: 'S-2' });
  });

  it('warns when a repository degrades and clears when it recovers', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ status: 'idle' })]);

    const degraded = tracker.reconcile([project({ status: 'offline' })]);
    expect(degraded[0]).toMatchObject({ kind: 'project.degraded', severity: 'warning' });

    const recovered = tracker.reconcile([project({ status: 'idle' })]);
    expect(recovered[0]).toMatchObject({ kind: 'project.recovered', severity: 'info' });
  });

  it('reports a repository that disappears from the sweep', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([project({ id: 'prj_a', name: 'Alpha' }), project({ id: 'prj_b', name: 'Beta' })]);

    const events = tracker.reconcile([project({ id: 'prj_a', name: 'Alpha' })]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'project.disconnected', severity: 'warning' });
    expect(events[0]?.title).toContain('Beta');
    expect(tracker.trackedCount).toBe(1);
  });

  it('keeps two repositories independent', () => {
    const tracker = new ProjectTransitionTracker();
    tracker.reconcile([
      project({ id: 'prj_a', name: 'Alpha', branch: 'main' }),
      project({ id: 'prj_b', name: 'Beta', branch: 'dev' }),
    ]);

    // Only Beta moves; Alpha must stay silent.
    const events = tracker.reconcile([
      project({ id: 'prj_a', name: 'Alpha', branch: 'main' }),
      project({ id: 'prj_b', name: 'Beta', branch: 'release' }),
    ]);

    expect(events).toHaveLength(1);
    expect(events[0]?.title).toContain('Beta');
    expect(events[0]?.source).toBe('prj_b');
  });
});
