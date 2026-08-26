import type { HistorySample } from '../../shared/types/core.js';
import { EmptyState } from './primitives.js';

/**
 * Percentage history drawn from the backend's bounded sample ring.
 *
 * Every point is a real sample. Gaps (a sample where the value was
 * unavailable) break the line instead of being interpolated, so the chart can
 * never imply data that was not collected.
 */
export function Sparkline({
  samples,
  field,
  label,
}: {
  samples: HistorySample[];
  field: 'cpuPercent' | 'memoryPercent' | 'commitPercent';
  label: string;
}) {
  const points = samples.map((sample) => sample[field]);
  const usable = points.filter((value): value is number => value !== null);

  if (usable.length < 2) {
    return <EmptyState>Collecting samples for {label}…</EmptyState>;
  }

  const width = 100;
  const height = 30;
  const stepX = width / Math.max(1, points.length - 1);

  // Fixed 0-100 domain: an auto-scaled axis would make a calm 3% CPU trace look
  // as dramatic as a 95% one.
  const toY = (value: number) => height - (Math.min(100, Math.max(0, value)) / 100) * height;

  const segments: string[] = [];
  let current: string[] = [];
  points.forEach((value, index) => {
    if (value === null) {
      if (current.length > 1) segments.push(current.join(' '));
      current = [];
      return;
    }
    current.push(`${(index * stepX).toFixed(2)},${toY(value).toFixed(2)}`);
  });
  if (current.length > 1) segments.push(current.join(' '));

  const latest = usable[usable.length - 1];
  const peak = Math.max(...usable);

  return (
    <svg
      className="spark"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`${label} over the last ${samples.length} samples. Current ${latest.toFixed(
        1,
      )} percent, peak ${peak.toFixed(1)} percent.`}
    >
      <line className="spark__axis" x1="0" y1={height} x2={width} y2={height} />
      {segments.map((segment, index) => (
        <polyline key={index} className="spark__line" points={segment} />
      ))}
    </svg>
  );
}
