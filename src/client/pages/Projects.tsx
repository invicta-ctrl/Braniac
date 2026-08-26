import { useState } from 'react';

import type { AdapterHealth, BraniacState } from '../../shared/types/core.js';
import { ProjectDetail } from '../components/ProjectDetail.js';
import { ProjectRow } from '../components/ProjectRow.js';
import { EmptyState, Panel, StatusDot } from '../components/primitives.js';
import { adapterTone } from '../lib/metrics.js';
import { countByStatus, findProject } from '../lib/projects.js';

/**
 * Projects: every repository a project source can currently read.
 *
 * Observation only. There is no control here to stage, commit, push, pull, or
 * check anything out, and none is stubbed either.
 */
export function Projects({ state }: { state: BraniacState }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = findProject(state.projects, selectedId);
  const source = state.adapters.find((adapter) => adapter.id === 'astral') ?? null;
  const counts = countByStatus(state.projects);

  return (
    <div className={selected === null ? 'projects' : 'projects projects--split'}>
      <div className="projects__list">
        <Panel
          title="Repositories"
          meta={
            state.projects.length === 0
              ? undefined
              : `${state.projects.length} tracked · ${counts.active} active`
          }
        >
          {state.projects.length === 0 ? (
            <EmptySource source={source} />
          ) : (
            <div className="project-list">
              {state.projects.map((project) => (
                <ProjectRow
                  key={project.repository.projectId}
                  project={project}
                  active={project.repository.projectId === selectedId}
                  onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      {selected !== null && (
        <ProjectDetail project={selected} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}

/** Explains why the list is empty without pretending a repository exists. */
function EmptySource({ source }: { source: AdapterHealth | null }) {
  if (source === null || source.status === 'disabled') {
    return <EmptyState>No project source is enabled in configuration.</EmptyState>;
  }
  if (source.status === 'offline') {
    return (
      <EmptyState>
        <StatusDot tone={adapterTone(source.status)} label="Project source offline" />
        {source.lastError ?? 'The project source is not reachable.'}
      </EmptyState>
    );
  }
  return (
    <EmptyState>
      <StatusDot tone={adapterTone(source.status)} label={`Project source ${source.status}`} />
      {source.detail ?? 'No repositories reported yet.'}
    </EmptyState>
  );
}
