import type { ProjectState, ProjectStatus } from '../../shared/types/core.js';
import type { Tone } from './metrics.js';

/** Presentation helpers for repository state. */

/**
 * Status colour.
 *
 * A dirty worktree is ordinary working state, so `active` stays calm: only a
 * repository Braniac cannot read is coloured as a problem.
 */
export function projectTone(status: ProjectStatus): Tone {
  switch (status) {
    case 'offline':
      return 'crit';
    case 'blocked':
    case 'unknown':
      return 'warn';
    case 'active':
      return 'ok';
    default:
      return 'idle';
  }
}

/** Abbreviated commit, or null when the source reported none. */
export function shortHead(head: string | null): string | null {
  if (head === null) return null;
  return /^[0-9a-f]{7,40}$/i.test(head) ? head.slice(0, 7) : head;
}

export function findProject(
  projects: ProjectState[],
  projectId: string | null,
): ProjectState | null {
  if (projectId === null) return null;
  return projects.find((project) => project.repository.projectId === projectId) ?? null;
}

/** Repositories worth showing on Overview: problems first, then active work. */
export function overviewProjects(projects: ProjectState[], limit = 4): ProjectState[] {
  return projects.slice(0, limit);
}

export function countByStatus(projects: ProjectState[]): Record<ProjectStatus, number> {
  const counts: Record<ProjectStatus, number> = {
    active: 0,
    idle: 0,
    blocked: 0,
    offline: 0,
    unknown: 0,
  };
  for (const project of projects) counts[project.status] += 1;
  return counts;
}
