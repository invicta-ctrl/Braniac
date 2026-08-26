import type { AttentionItem, BraniacState } from '../../shared/types/core.js';
import { ActivityList } from '../components/ActivityList.js';
import { AdapterList } from '../components/AdapterList.js';
import { AttentionList } from '../components/AttentionList.js';
import { MetricRow, InfoRow } from '../components/MetricRow.js';
import { Sparkline } from '../components/Sparkline.js';
import { Panel } from '../components/primitives.js';
import { formatDuration, formatBytes } from '../lib/format.js';
import { findMetric, runtimeTone } from '../lib/metrics.js';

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
        <Panel title="Adapters">
          <AdapterList adapters={state.adapters} />
        </Panel>

        <Panel title="Activity" meta={`${state.activity.length} retained`}>
          <ActivityList events={state.activity} />
        </Panel>
      </div>
    </>
  );
}
