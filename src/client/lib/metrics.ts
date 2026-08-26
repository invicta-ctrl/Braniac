import type {
  AdapterStatus,
  AttentionItem,
  BraniacState,
  SystemMetric,
} from '../../shared/types/core.js';

/**
 * Presentation-level derivations.
 *
 * Deliberately free of thresholds: severity shown next to a metric comes from
 * the attention items the backend already produced, so the UI never re-decides
 * what "too high" means. The one exception is the client-only stream state,
 * which the server cannot observe.
 */

export type Tone = 'ok' | 'warn' | 'crit' | 'idle';

export function findMetric(state: BraniacState | null, id: string): SystemMetric | null {
  return state?.system?.metrics.find((metric) => metric.id === id) ?? null;
}

/** Severity of the attention item attached to a metric, if any. */
export function metricTone(metric: SystemMetric | null, attention: AttentionItem[]): Tone {
  if (metric === null || !metric.available) return 'idle';
  const item = attention.find((entry) => entry.metricId === metric.id);
  if (item === undefined) return 'ok';
  return item.severity === 'critical' ? 'crit' : 'warn';
}

export function adapterTone(status: AdapterStatus): Tone {
  switch (status) {
    case 'healthy':
      return 'ok';
    case 'degraded':
      return 'warn';
    case 'offline':
      return 'crit';
    default:
      return 'idle';
  }
}

export function runtimeTone(state: BraniacState | null): Tone {
  if (state === null) return 'idle';
  if (state.runtime.status === 'degraded') return 'warn';
  if (state.runtime.status === 'starting') return 'idle';
  return state.attention.some((item) => item.severity === 'critical') ? 'crit' : 'ok';
}

export const STREAM_ATTENTION_ID = 'stream.disconnected';

/**
 * The browser is the only place that knows the live stream dropped, so this
 * client-side item is synthesized here and merged into the server's list.
 */
export function streamAttentionItem(since: number): AttentionItem {
  return {
    id: STREAM_ATTENTION_ID,
    severity: 'critical',
    title: 'Live stream disconnected',
    detail:
      'The browser lost the Braniac event stream and is retrying. Values below are the last received, not live.',
    source: 'browser',
    since: new Date(since).toISOString(),
    metricId: null,
  };
}

export function mergeAttention(
  serverItems: AttentionItem[],
  clientItems: AttentionItem[],
): AttentionItem[] {
  const merged = [...clientItems, ...serverItems];
  return merged.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}
