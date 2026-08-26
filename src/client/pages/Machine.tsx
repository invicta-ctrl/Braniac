import type { AttentionItem, BraniacState } from '../../shared/types/core.js';
import { MetricRow, InfoRow } from '../components/MetricRow.js';
import { ProcessTable } from '../components/ProcessTable.js';
import { Sparkline } from '../components/Sparkline.js';
import { EmptyState, Panel } from '../components/primitives.js';
import { formatCount, formatRelative } from '../lib/format.js';
import { findMetric } from '../lib/metrics.js';

/** Machine: the full normalized telemetry surface for this host. */
export function Machine({
  state,
  attention,
}: {
  state: BraniacState;
  attention: AttentionItem[];
}) {
  const { system } = state;

  if (system === null) {
    return (
      <Panel title="Machine">
        <EmptyState>
          The system adapter is disabled in configuration, so no machine telemetry is collected.
        </EmptyState>
      </Panel>
    );
  }

  return (
    <>
      <div className="grid">
        <Panel title="Processor" meta={formatRelative(system.collectedAt)}>
          <MetricRow metric={findMetric(state, 'cpu.usage')} attention={attention} />
          <MetricRow metric={findMetric(state, 'cpu.count')} attention={attention} showBar={false} />
          <InfoRow label="Model" value={system.host.cpuModel} />
          <div className="panel__body--pad">
            <Sparkline samples={state.history} field="cpuPercent" label="CPU load" />
          </div>
        </Panel>

        <Panel title="Memory">
          <MetricRow metric={findMetric(state, 'memory.physical')} attention={attention} />
          <MetricRow metric={findMetric(state, 'memory.commit')} attention={attention} />
          <div className="panel__body--pad">
            <Sparkline samples={state.history} field="memoryPercent" label="Physical memory" />
          </div>
        </Panel>
      </div>

      <div className="grid">
        <Panel title="Storage and uptime">
          <MetricRow metric={findMetric(state, 'disk.primary')} attention={attention} />
          <MetricRow metric={findMetric(state, 'system.uptime')} attention={attention} showBar={false} />
          <MetricRow metric={findMetric(state, 'process.count')} attention={attention} showBar={false} />
        </Panel>

        <Panel title="Graphics">
          <MetricRow metric={findMetric(state, 'gpu.utilization')} attention={attention} />
          <MetricRow metric={findMetric(state, 'gpu.memory')} attention={attention} />
          <MetricRow
            metric={findMetric(state, 'gpu.temperature')}
            attention={attention}
            showBar={false}
          />
        </Panel>
      </div>

      <Panel
        title="Top memory consumers"
        meta={
          system.processes.totalCount === null
            ? undefined
            : `${formatCount(system.processes.totalCount)} processes running`
        }
      >
        <ProcessTable snapshot={system.processes} />
      </Panel>

      <Panel title="Host">
        <InfoRow label="Platform" value={`${system.host.platform} ${system.host.release}`} />
        <InfoRow label="Architecture" value={system.host.arch} />
        <InfoRow label="Telemetry freshness" value={system.freshness} />
        <InfoRow label="Last sample" value={formatRelative(system.collectedAt)} />
      </Panel>
    </>
  );
}
