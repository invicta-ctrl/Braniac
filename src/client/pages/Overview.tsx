import type { AttentionItem, BraniacState } from '../../shared/types/core.js';
import { ActivityList } from '../components/ActivityList.js';
import { AdapterList } from '../components/AdapterList.js';
import { AttentionList } from '../components/AttentionList.js';
import { MetricRow, InfoRow } from '../components/MetricRow.js';
import { Sparkline } from '../components/Sparkline.js';
import { EmptyState, Panel, StatusDot } from '../components/primitives.js';
import { formatDuration, formatBytes } from '../lib/format.js';
import { findMetric, runtimeTone } from '../lib/metrics.js';
import { countByStatus, overviewProjects, projectTone, shortHead } from '../lib/projects.js';

/**
 * Overview: exceptions first, then the load that matters, then background
 * health. Nothing decorative, and nothing that is not a real measurement.
 */
export function Overview({
  state,
  attention,
}: {
  state: BraniacState;
  attention: AttentionItem[];
}) {
  const worst = attention.some((item) => item.severity === 'critical')
    ? 'crit'
    : attention.length > 0
      ? 'warn'
      : 'idle';
  const counts = countByStatus(state.projects);

  return (
    <>
      <Panel
        title="Attention"
        tone={worst}
        meta={attention.length === 0 ? 'clear' : `${attention.length} active`}
      >
        <AttentionList items={attention} />
      </Panel>

      <div className="grid">
        <Panel title="Load" meta={`${state.history.length} samples retained`}>
          <MetricRow metric={findMetric(state, 'cpu.usage')} attention={attention} />
          <MetricRow metric={findMetric(state, 'memory.physical')} attention={attention} />
          <MetricRow metric={findMetric(state, 'memory.commit')} attention={attention} />
          <div className="panel__body--pad">
            <Sparkline samples={state.history} field="cpuPercent" label="CPU load" />
          </div>
        </Panel>

        <Panel title="Braniac runtime" tone={runtimeTone(state)} meta={state.runtime.status}>
          <InfoRow label="Version" value={`${state.runtime.version} (contract ${state.contractVersion})`} />
          <InfoRow label="Uptime" value={formatDuration(state.runtime.uptimeSeconds)} />
          <InfoRow label="Process" value={`pid ${state.runtime.pid}`} />
          <InfoRow label="Own memory" value={formatBytes(state.runtime.rssBytes)} />
          <InfoRow
            label="Sampling"
            value={`${state.runtime.fastSamplingIntervalMs}ms fast · ${state.runtime.slowSamplingIntervalMs}ms deep`}
          />
          <InfoRow label="Samples taken" value={String(state.runtime.sampleCount)} />
          <InfoRow label="Stream clients" value={String(state.runtime.streamClients)} />
        </Panel>
      </div>

      <div className="grid grid--wide">
        <Panel
          title="Projects"
          meta={
            state.projects.length === 0
              ? undefined
              : `${state.projects.length} tracked · ${counts.active} active`
          }
        >
          {state.projects.length === 0 ? (
            <EmptyState>No project source is reporting repositories.</EmptyState>
          ) : (
            <table className="table">
              <caption className="visually-hidden">Tracked repositories</caption>
              <thead>
                <tr>
                  <th scope="col">Repository</th>
                  <th scope="col">Branch</th>
                  <th scope="col">HEAD</th>
                  <th scope="col">Worktree</th>
                </tr>
              </thead>
              <tbody>
                {overviewProjects(state.projects).map((project) => (
                  <tr key={project.repository.projectId}>
                    <td>
                      <StatusDot
                        tone={projectTone(project.status)}
                        label={`${project.repository.name} ${project.status}`}
                      />{' '}
                      {project.repository.name}
                    </td>
                    <td>{project.git.branch ?? '—'}</td>
                    <td className="num">{shortHead(project.git.head) ?? '—'}</td>
                    <td>
                      {project.git.dirty === null
                        ? '—'
                        : project.git.dirty
                          ? `dirty · ${project.git.changedFiles ?? '?'}`
                          : 'clean'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Adapters">
          <AdapterList adapters={state.adapters} />
        </Panel>
      </div>

      <Panel title="Activity" meta={`${state.activity.length} retained`}>
        <ActivityList events={state.activity} />
      </Panel>
    </>
  );
}
