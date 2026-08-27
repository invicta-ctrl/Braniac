import { createHash } from 'node:crypto';

import type { GitState, ProjectCurrent, ProjectStatus, RepositoryRef } from '../../../shared/types/core.js';

/**
 * Astral-native payloads to Braniac contracts.
 *
 * Everything here is pure so the mapping can be tested against recorded real
 * responses. Nothing in this module performs I/O, and no Astral-native shape is
 * allowed past it.
 */

/** Fields Braniac reads from `open_workspace` / `git_status`. */
export interface AstralWorkspacePayload {
  workspace_id?: unknown;
  selected_workspace_id?: unknown;
  root?: unknown;
  git_status?: unknown;
}

/** Fields Braniac reads from `astral_resume`. */
export interface AstralResumePayload {
  recovery_state?: unknown;
  branch?: unknown;
  head?: unknown;
  state?: unknown;
  current_step?: unknown;
  next_action?: unknown;
  authority?: {
    active_spec?: unknown;
    active_slice?: unknown;
    current_pointer_spec?: unknown;
    current_pointer_slice?: unknown;
  };
}

/** Fields Braniac reads from `show_changes`. */
export interface AstralChangesPayload {
  changed?: unknown;
  changed_files?: unknown;
  additions?: unknown;
  deletions?: unknown;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Stable project identity.
 *
 * Derived from the normalized absolute root, never from the display name: two
 * worktrees of one repository, or two unrelated repositories whose folders are
 * both called `api`, must never collide. Hashing also keeps the identifier
 * free of path detail, so it stays safe to expose if Braniac is later reached
 * remotely.
 */
export function projectIdForRoot(root: string): string {
  const normalized = root.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  return `prj_${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`;
}

/** Basename of a Windows or POSIX path. */
export function repositoryName(root: string): string {
  const trimmed = root.replace(/[\\/]+$/, '');
  const separator = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  const name = separator >= 0 ? trimmed.slice(separator + 1) : trimmed;
  return name === '' ? 'workspace' : name;
}

/**
 * Shortened root for display: the last two segments only.
 *
 * The UI never needs the full path, and limiting it here means a future remote
 * profile can drop the absolute root without changing any component.
 */
export function displayRoot(root: string): string {
  const parts = root.replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts.length <= 2) return parts.join('/');
  return `…/${parts.slice(-2).join('/')}`;
}

export function buildRepositoryRef(root: string, workspaceId: string | null): RepositoryRef {
  return {
    projectId: projectIdForRoot(root),
    workspaceId,
    name: repositoryName(root),
    root,
    rootDisplay: displayRoot(root),
  };
}

export interface ParsedPorcelain {
  branch: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  changedFiles: number;
  changedSample: string[];
  detached: boolean;
}

/**
 * Parse `git status --porcelain -b` output as returned by Astral.
 *
 * The header line carries branch, upstream, and divergence; the remaining
 * lines are one entry per changed path. Only the path portion is kept, and the
 * sample is bounded, so a repository with thousands of changes cannot bloat the
 * state envelope.
 */
export function parsePorcelain(status: string, sampleSize: number): ParsedPorcelain {
  const lines = status.split('\n').map((line) => line.replace(/\r$/, ''));
  const result: ParsedPorcelain = {
    branch: null,
    upstream: null,
    ahead: null,
    behind: null,
    changedFiles: 0,
    changedSample: [],
    detached: false,
  };

  for (const line of lines) {
    if (line.trim() === '') continue;

    if (line.startsWith('## ')) {
      const header = line.slice(3).trim();
      if (header.startsWith('HEAD (no branch)') || header.startsWith('HEAD(no branch)')) {
        result.detached = true;
        continue;
      }

      const divergence = /\[(.+)\]$/.exec(header);
      if (divergence) {
        const ahead = /ahead (\d+)/.exec(divergence[1]);
        const behind = /behind (\d+)/.exec(divergence[1]);
        if (ahead) result.ahead = Number(ahead[1]);
        if (behind) result.behind = Number(behind[1]);
      }

      const withoutDivergence = header.replace(/\s*\[.+\]$/, '');
      const [branch, upstream] = withoutDivergence.split('...');
      result.branch = str(branch);
      result.upstream = str(upstream);
      continue;
    }

    result.changedFiles += 1;
    if (result.changedSample.length < sampleSize) {
      // Drop the two-column status code and any rename arrow target.
      const path = line.slice(2).trim().split(' -> ').pop() ?? line.trim();
      if (path !== '') result.changedSample.push(path);
    }
  }

  return result;
}

export interface GitStateInput {
  status: string | null;
  resume: AstralResumePayload | null;
  changes: AstralChangesPayload | null;
  sampleSize: number;
}

/**
 * Merge the porcelain status, recovery snapshot, and change summary.
 *
 * `astral_resume` is the only source that reports a commit SHA, so HEAD comes
 * from there; branch is taken from the porcelain header when present because
 * that reflects the live worktree rather than the last checkpoint.
 */
export function buildGitState(input: GitStateInput): GitState {
  const parsed = input.status === null ? null : parsePorcelain(input.status, input.sampleSize);

  const changedFromSummary = Array.isArray(input.changes?.changed_files)
    ? input.changes.changed_files.length
    : null;
  const changedFiles = parsed?.changedFiles ?? changedFromSummary;

  /*
   * Cleanliness needs positive evidence.
   *
   * With porcelain, the change count settles it. Without porcelain there may be
   * no repository at all, and a change summary reporting `changed: false` for a
   * directory that is not a repository would otherwise be read as "clean" —
   * asserting something about a repository that does not exist. Only a positive
   * `changed: true` is trustworthy in that case; anything else is unknown.
   */
  const dirty =
    parsed !== null ? parsed.changedFiles > 0 : input.changes?.changed === true ? true : null;

  return {
    branch: parsed?.branch ?? str(input.resume?.branch),
    detached: parsed?.detached ?? false,
    head: str(input.resume?.head),
    upstream: parsed?.upstream ?? null,
    ahead: parsed?.ahead ?? null,
    behind: parsed?.behind ?? null,
    dirty,
    changedFiles,
    additions: num(input.changes?.additions),
    deletions: num(input.changes?.deletions),
    changedSample: parsed?.changedSample ?? [],
  };
}

/**
 * Current accepted work, straight from Astral's recovery snapshot.
 *
 * Braniac does not parse another repository's pointer files: what it reports is
 * exactly what the deterministic source reported, or null.
 */
export function buildProjectCurrent(resume: AstralResumePayload | null): ProjectCurrent {
  const authority = resume?.authority;
  return {
    spec: str(authority?.active_spec) ?? str(authority?.current_pointer_spec),
    slice: str(authority?.active_slice) ?? str(authority?.current_pointer_slice),
    step: str(resume?.current_step),
    nextAction: str(resume?.next_action),
    recoveryState: str(resume?.recovery_state),
  };
}

export interface ProjectStatusInput {
  reachable: boolean;
  stale: boolean;
  git: GitState;
  current: ProjectCurrent;
}

/**
 * Operational status of one project.
 *
 * `active` means the source reports work in progress — a dirty worktree or a
 * recorded current slice. Everything reachable and quiet is `idle`. Nothing
 * here invents a state the source did not support: a project with no usable
 * git information is `unknown`, not `idle`.
 */
export function deriveProjectStatus(input: ProjectStatusInput): ProjectStatus {
  if (!input.reachable) return 'offline';
  if (input.stale) return 'unknown';
  if (input.current.recoveryState === 'BLOCKED') return 'blocked';
  if (input.git.branch === null && input.git.head === null) return 'unknown';
  if (input.git.dirty === true || input.current.slice !== null) return 'active';
  return 'idle';
}

/** Short commit for display; null stays null rather than becoming a dash. */
export function abbreviateHead(head: string | null): string | null {
  if (head === null) return null;
  return /^[0-9a-f]{7,40}$/i.test(head) ? head.slice(0, 7) : head.slice(0, 12);
}
