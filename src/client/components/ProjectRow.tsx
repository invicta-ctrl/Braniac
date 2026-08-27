import type { ProjectState } from '../../shared/types/core.js';
import { UNAVAILABLE, formatRelative } from '../lib/format.js';
import { projectTone, shortHead } from '../lib/projects.js';
import { FreshnessTag, StatusDot } from './primitives.js';

/**
 * One compact repository row.
 *
 * Unavailable fields render as a dash rather than being hidden, so a missing
 * upstream reads differently from a repository that has not been read yet.
 */
export function ProjectRow({
  project,
  active,
  onSelect,
}: {
  project: ProjectState;
  active: boolean;
  onSelect: (projectId: string) => void;
}) {
  const { repository, git } = project;
  const dirtyLabel =
    git.dirty === null
      ? UNAVAILABLE
      : git.dirty
        ? `dirty · ${git.changedFiles ?? '?'} change${git.changedFiles === 1 ? '' : 's'}`
        : 'clean';

  return (
    <button
      type="button"
      className={`project${active ? ' project--active' : ''}`}
      onClick={() => onSelect(repository.projectId)}
      aria-expanded={active}
      aria-label={`${repository.name}, ${project.status}, branch ${git.branch ?? 'unknown'}`}
    >
      <span className="project__head">
        <StatusDot tone={projectTone(project.status)} label={`${repository.name} ${project.status}`} />
        <span className="project__name">{repository.name}</span>
        {project.selected && <span className="project__flag">default</span>}
        {project.origin === 'registered' && (
          <span className="project__flag project__flag--registered">registered</span>
        )}
        <span className="project__status">{project.status}</span>
      </span>

      <span className="project__branch" title={git.branch ?? undefined}>
        {/* Detached is a definite state, not a missing branch name. */}
        {git.detached ? <span className="project__detached">detached HEAD</span> : (git.branch ?? UNAVAILABLE)}
      </span>

      <span className="project__meta">
        <span className="project__sha">{shortHead(git.head) ?? UNAVAILABLE}</span>
        <span className={git.dirty === true ? 'project__dirty' : 'project__clean'}>{dirtyLabel}</span>
        {(git.ahead ?? 0) > 0 && <span className="project__delta">↑{git.ahead}</span>}
        {(git.behind ?? 0) > 0 && <span className="project__delta">↓{git.behind}</span>}
      </span>

      <span className="project__sub">
        <FreshnessTag source={project.source} />
        <span>{formatRelative(project.source.collectedAt)}</span>
        {project.current.slice !== null && (
          <span className="project__slice">{project.current.slice}</span>
        )}
      </span>
    </button>
  );
}
