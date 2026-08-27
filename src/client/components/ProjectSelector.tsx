import type { ProjectState } from '../../shared/types/core.js';
import { projectTone } from '../lib/projects.js';
import { StatusDot } from './primitives.js';

/**
 * Chooses the project the console focuses on.
 *
 * A native select: it is one control, it is keyboard and screen-reader
 * accessible without any work, and it stays compact when the registry grows.
 * Selecting a project changes what is shown and nothing else.
 */
export function ProjectSelector({
  projects,
  activeId,
  onSelect,
}: {
  projects: ProjectState[];
  activeId: string | null;
  onSelect: (projectId: string | null) => void;
}) {
  if (projects.length === 0) return null;

  const active = projects.find((project) => project.repository.projectId === activeId) ?? null;

  return (
    <div className="selector">
      <label className="selector__label" htmlFor="active-project">
        Active project
      </label>

      <span className="selector__control">
        {active !== null && (
          <StatusDot
            tone={projectTone(active.status)}
            label={`${active.repository.name} ${active.status}`}
          />
        )}
        <select
          id="active-project"
          className="selector__select"
          value={activeId ?? ''}
          onChange={(event) => onSelect(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">All projects</option>
          {projects.map((project) => (
            <option key={project.repository.projectId} value={project.repository.projectId}>
              {project.repository.name}
              {project.reachable ? '' : ' (unreachable)'}
            </option>
          ))}
        </select>
      </span>

      {active !== null && (
        <span className="selector__target">
          <span className="selector__target-label">Target</span>
          <code className="selector__target-id">{active.repository.projectId}</code>
          <span className="selector__readonly">read-only</span>
        </span>
      )}
    </div>
  );
}
