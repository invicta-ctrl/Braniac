import type { AttentionItem, SystemMetric } from '../../shared/types/core.js';
import { UNAVAILABLE, formatMetricValue, formatPercent } from '../lib/format.js';
import { metricTone, type Tone } from '../lib/metrics.js';
import { FreshnessTag } from './primitives.js';

/**
 * One compact status row: label, readout, utilization bar, provenance.
 *
 * An unavailable metric renders as an explicit dash with its reason rather than
 * disappearing, so the operator can tell "not collected" from "zero".
 */
export function MetricRow({
  metric,
  attention,
  showBar = true,
}: {
  metric: SystemMetric | null;
  attention: AttentionItem[];
  showBar?: boolean;
}) {
  if (metric === null) return null;

  const tone = metricTone(metric, attention);
  const percent = metric.percent;
  const hasBar = showBar && percent !== null && metric.available;

  return (
    <div className="metric">
      <span className="metric__label">{metric.label}</span>
      <span className={valueClass(metric.available, tone)}>{formatMetricValue(metric)}</span>

      {hasBar && (
        <div
          className="bar"
          role="progressbar"
          aria-label={`${metric.label} utilization`}
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={formatPercent(percent)}
        >
          <div
            className={barClass(tone)}
            style={{ transform: `scaleX(${Math.min(100, Math.max(0, percent)) / 100})` }}
          />
        </div>
      )}

      <div className="metric__sub">
        <FreshnessTag source={metric.source} />
        {metric.available && percent !== null && metric.unit === 'bytes' && (
          <span>{formatPercent(percent)} used</span>
        )}
        {!metric.available && <span>{metric.source.note ?? 'not available'}</span>}
      </div>
    </div>
  );
}

function valueClass(available: boolean, tone: Tone): string {
  if (!available) return 'metric__value metric__value--unavailable';
  if (tone === 'crit') return 'metric__value metric__value--crit';
  if (tone === 'warn') return 'metric__value metric__value--warn';
  return 'metric__value';
}

function barClass(tone: Tone): string {
  if (tone === 'crit') return 'bar__fill bar__fill--crit';
  if (tone === 'warn') return 'bar__fill bar__fill--warn';
  return 'bar__fill';
}

/** Simple label/value row for values that are not `SystemMetric`s. */
export function InfoRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="metric">
      <span className="metric__label">{label}</span>
      <span className={value === null ? 'metric__value metric__value--unavailable' : 'metric__value'}>
        {value ?? UNAVAILABLE}
      </span>
    </div>
  );
}
