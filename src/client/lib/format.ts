import type { MetricUnit, SystemMetric } from '../../shared/types/core.js';

/** Display helpers. All of them return "—" rather than inventing a value. */

export const UNAVAILABLE = '—';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

export function formatBytes(bytes: number | null, fractionDigits = 1): string {
  if (bytes === null || !Number.isFinite(bytes)) return UNAVAILABLE;
  if (bytes < 1024) return `${Math.round(bytes)} B`;

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(fractionDigits)} ${BYTE_UNITS[unitIndex]}`;
}

export function formatPercent(percent: number | null, fractionDigits = 1): string {
  if (percent === null || !Number.isFinite(percent)) return UNAVAILABLE;
  return `${percent.toFixed(fractionDigits)}%`;
}

export function formatCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return UNAVAILABLE;
  return value.toLocaleString();
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return UNAVAILABLE;
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${total % 60}s`;
  return `${total}s`;
}

export function formatUnit(value: number | null, unit: MetricUnit): string {
  switch (unit) {
    case 'bytes':
      return formatBytes(value);
    case 'percent':
      return formatPercent(value);
    case 'seconds':
      return formatDuration(value);
    case 'celsius':
      return value === null ? UNAVAILABLE : `${Math.round(value)} °C`;
    case 'count':
      return formatCount(value);
    default:
      return value === null ? UNAVAILABLE : String(value);
  }
}

/** Primary readout for a metric: `used / total` when the metric is bounded. */
export function formatMetricValue(metric: SystemMetric): string {
  if (!metric.available) return UNAVAILABLE;
  if (metric.unit === 'bytes' && metric.total !== null) {
    return `${formatBytes(metric.value)} / ${formatBytes(metric.total)}`;
  }
  return formatUnit(metric.value, metric.unit);
}

export function formatClockTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return UNAVAILABLE;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Compact relative age, e.g. `4s ago`. */
export function formatRelative(iso: string | null, now: number = Date.now()): string {
  if (iso === null) return 'never';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return UNAVAILABLE;

  const seconds = Math.max(0, Math.round((now - parsed) / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
