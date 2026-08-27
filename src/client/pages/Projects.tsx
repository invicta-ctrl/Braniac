import { useState } from 'react';

import type { AdapterHealth, BraniacState } from '../../shared/types/core.js';
import { ProjectDetail } from '../components/ProjectDetail.js';
import { ProjectRow } from '../components/ProjectRow.js';
import { ProjectSelector } from '../components/ProjectSelector.js';
import { EmptyState, Panel, StatusDot } from '../components/primitives.js';
import { adapterTone } from '../lib/metrics.js';
import { countByStatus, findProject } from '../lib/projects.js';
import { useActiveProject } from '../lib/useActiveProject.js';

/**
 * Projects: every repository Braniac knows about, whether or not a project
 * source can currently read it.
 *
 * Observation only. There is no control here to stage, commit, push, pull, or
 * check anything out, and none is stubbed either. Selecting a project changes
 * what is shown; it grants nothing.
 */
export function Projects({ state }: { state: BraniacState }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const { project: active, activeId, select } = useActiveProject(state.projects);

  const source = state.adapters.find((adapter) => adapter.id === 'astral') ?? null;
  const counts = countByStatus(state.projects);

  // Focusing a project narrows the list to it; the selector always shows all.
  const listed = active === null ? state.projects : [active];
  const open = findProject(listed, openId);
  const registry = state.projects.find((project) => project.registry !== null)?.registry ?? null;
  const unreachable = state.projects.filter((project) => !project.reachable).length;

  return (
    <div className={open === null ? 'projects' : 'projects projects--split'}>
      <div className="projects__list">
        <Panel
          title="Repositories"
          meta={
            state.projects.length === 0
              ? undefined
              : `${state.projects.length} known · ${counts.active} active${
                  unreachable === 0 ? '' : ` · ${unreachable} unreachable`
                }`
          }
        >
          <ProjectSelector projects={state.projects} activeId={activeId} onSelect={select} />

          {state.projects.length === 0 ? (
            <EmptySource source={source} />
          ) : (
            <div className="project-list">
              {listed.map((project) => (
                <ProjectRow
                  key={project.repository.projectId}
                  project={project}
                  active={project.repository.projectId === openId}
                  onSelect={(id) => setOpenId((current) => (current === id ? null : id))}
                />
              ))}
            </div>
          )}

          {registry !== null && (
            <p className="note">
              Project list from {registry.label}
              {registry.authoritative
                ? '.'
                : ' — a convenience list, not repository governance.'}
            </p>
          )}
        </Panel>
      </div>

      {open !== null && <ProjectDetail project={open} onClose={() => setOpenId(null)} />}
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
