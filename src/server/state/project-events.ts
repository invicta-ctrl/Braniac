import type { ActivitySeverity, ProjectState } from '../../shared/types/core.js';

/**
 * Turns successive project snapshots into meaningful transitions.
 *
 * The Astral sweep runs every few seconds; emitting its output as events would
 * bury the log. This tracker remembers the last observed shape of each project
 * and reports only genuine changes — a branch that moved, a worktree that
 * became dirty, a repository that dropped out.
 */

export interface ProjectTransition {
  kind: string;
  severity: ActivitySeverity;
  title: string;
  detail: string | null;
  source: string;
}

interface ProjectFingerprint {
  name: string;
  branch: string | null;
  head: string | null;
  dirty: boolean | null;
  slice: string | null;
  status: ProjectState['status'];
}

function fingerprint(project: ProjectState): ProjectFingerprint {
  return {
    name: project.repository.name,
    branch: project.git.branch,
    head: project.git.head,
    dirty: project.git.dirty,
    slice: project.current.slice,
    status: project.status,
  };
}

const SHORT = (head: string | null) => (head === null ? 'unknown' : head.slice(0, 7));

export class ProjectTransitionTracker {
  private readonly seen = new Map<string, ProjectFingerprint>();

  /**
   * Compare a sweep against the previous one.
   *
   * The first time a project is observed it produces a single `connected`
   * event rather than one event per field, so startup does not read as a burst
   * of changes.
   */
  reconcile(projects: ProjectState[]): ProjectTransition[] {
    const transitions: ProjectTransition[] = [];
    const present = new Set<string>();

    for (const project of projects) {
      const id = project.repository.projectId;
      present.add(id);
      const next = fingerprint(project);
      const previous = this.seen.get(id);
      this.seen.set(id, next);

      if (previous === undefined) {
        transitions.push({
          kind: 'project.connected',
          severity: 'info',
          title: `${next.name} repository connected`,
          detail: describeInitial(next),
          source: project.repository.projectId,
        });
        continue;
      }

      if (previous.branch !== next.branch) {
        transitions.push({
          kind: 'project.branch_changed',
          severity: 'info',
          title: `${next.name} switched branch`,
          detail: `${previous.branch ?? 'unknown'} → ${next.branch ?? 'unknown'}`,
          source: id,
        });
      } else if (previous.head !== next.head && next.head !== null) {
        // Only report a moved HEAD when the branch itself did not change,
        // since a checkout already explains the new commit.
        transitions.push({
          kind: 'project.head_changed',
          severity: 'info',
          title: `${next.name} HEAD changed`,
          detail: `${SHORT(previous.head)} → ${SHORT(next.head)}`,
          source: id,
        });
      }

      if (previous.dirty !== next.dirty && next.dirty !== null) {
        transitions.push({
          kind: next.dirty ? 'project.dirty' : 'project.clean',
          severity: 'info',
          title: `${next.name} ${next.dirty ? 'has uncommitted changes' : 'is clean'}`,
          detail: next.dirty ? changeSummary(projects, id) : 'Worktree matches HEAD.',
          source: id,
        });
      }

      if (previous.slice !== next.slice && next.slice !== null) {
        transitions.push({
          kind: 'project.slice_changed',
          severity: 'info',
          title: `${next.name} slice changed`,
          detail: next.slice,
          source: id,
        });
      }

      if (previous.status !== next.status) {
        const wentOffline = next.status === 'offline' || next.status === 'unknown';
        transitions.push({
          kind: wentOffline ? 'project.degraded' : 'project.recovered',
          severity: wentOffline ? 'warning' : 'info',
          title: `${next.name} repository ${next.status}`,
          detail: project.note,
          source: id,
        });
      }
    }

    for (const [id, previous] of [...this.seen.entries()]) {
      if (present.has(id)) continue;
      this.seen.delete(id);
      transitions.push({
        kind: 'project.disconnected',
        severity: 'warning',
        title: `${previous.name} repository no longer listed`,
        detail: 'No longer reported by the project source.',
        source: id,
      });
    }

    return transitions;
  }

  get trackedCount(): number {
    return this.seen.size;
  }
}

function describeInitial(fp: ProjectFingerprint): string {
  const parts = [fp.branch ?? 'unknown branch'];
  if (fp.head !== null) parts.push(SHORT(fp.head));
  if (fp.dirty === true) parts.push('dirty');
  else if (fp.dirty === false) parts.push('clean');
  return parts.join(' · ');
}

function changeSummary(projects: ProjectState[], projectId: string): string {
  const project = projects.find((entry) => entry.repository.projectId === projectId);
  const count = project?.git.changedFiles ?? null;
  if (count === null) return 'Worktree differs from HEAD.';
  return `${count} changed file${count === 1 ? '' : 's'}.`;
}
