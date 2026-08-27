import { useMemo, useState } from 'react';

import { Activity } from '../pages/Activity.js';
import { Machine } from '../pages/Machine.js';
import { Overview } from '../pages/Overview.js';
import { Projects } from '../pages/Projects.js';
import { Settings } from '../pages/Settings.js';
import { StatusDot } from '../components/primitives.js';
import { formatPercent, formatRelative } from '../lib/format.js';
import {
  findMetric,
  mergeAttention,
  runtimeTone,
  streamAttentionItem,
  type Tone,
} from '../lib/metrics.js';
import { useBraniacStream } from '../lib/useBraniacStream.js';

/**
 * Application shell.
 *
 * One stream feeds every view; switching views never re-fetches telemetry.
 * Routing is a local state machine rather than a router dependency — three
 * views do not justify one.
 */

type ViewId = 'overview' | 'projects' | 'machine' | 'activity' | 'settings';

const VIEWS: { id: ViewId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'projects', label: 'Projects' },
  { id: 'machine', label: 'Machine' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];

export function App() {
  const [view, setView] = useState<ViewId>('overview');
  const { state, status, lastFrameAt, disconnectedSince, contractError } = useBraniacStream();

  const attention = useMemo(() => {
    const serverItems = state?.attention ?? [];
    const clientItems = disconnectedSince === null ? [] : [streamAttentionItem(disconnectedSince)];
    return mergeAttention(serverItems, clientItems);
  }, [state, disconnectedSince]);

  const criticalCount = attention.filter((item) => item.severity === 'critical').length;
  const warningCount = attention.length - criticalCount;

  return (
    <div className="shell">
      <div className="brand">
        <span className="brand__mark">Braniac</span>
        <span className="brand__version">{state?.runtime.version ?? ''}</span>
      </div>

      <header className="topbar">
        <StreamIndicator status={status} lastFrameAt={lastFrameAt} />
        {state !== null && (
          <>
            <TopbarItem
              label="Runtime"
              value={state.runtime.status}
              tone={runtimeTone(state)}
            />
            <TopbarItem
              label="CPU"
              value={formatPercent(findMetric(state, 'cpu.usage')?.percent ?? null)}
            />
            <TopbarItem
              label="RAM"
              value={formatPercent(findMetric(state, 'memory.physical')?.percent ?? null)}
            />
            <span className="topbar__spacer" />
            <TopbarItem label="Sampled" value={formatRelative(state.system?.collectedAt ?? null)} />
          </>
        )}
      </header>

      <nav className="nav" aria-label="Braniac sections">
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="nav__link"
            aria-current={view === entry.id ? 'page' : undefined}
            onClick={() => setView(entry.id)}
          >
            {entry.label}
            {entry.id === 'overview' && criticalCount > 0 && (
              <span className="nav__badge" aria-label={`${criticalCount} critical items`}>
                {criticalCount}
              </span>
            )}
            {entry.id === 'overview' && criticalCount === 0 && warningCount > 0 && (
              <span
                className="nav__badge nav__badge--warn"
                aria-label={`${warningCount} warnings`}
              >
                {warningCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      <main className="main">
        {contractError !== null && (
          <p className="banner" role="alert">
            <StatusDot tone="crit" label="State contract rejected" />
            {contractError}
          </p>
        )}
        {state === null ? (
          <ConnectingState status={status} />
        ) : (
          <>
            {status === 'reconnecting' && (
              <p className="banner" role="status">
                <StatusDot tone="crit" label="Stream disconnected" />
                Live stream lost. Retrying automatically — values below are the last received
                {lastFrameAt === null ? '' : ` (${formatRelative(new Date(lastFrameAt).toISOString())})`}.
              </p>
            )}
            {view === 'overview' && <Overview state={state} attention={attention} />}
            {view === 'projects' && <Projects state={state} />}
            {view === 'machine' && <Machine state={state} attention={attention} />}
            {view === 'activity' && <Activity state={state} />}
            {view === 'settings' && <Settings state={state} />}
          </>
        )}
      </main>
    </div>
  );
}

function TopbarItem({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <span className="topbar__item">
      {tone !== undefined && <StatusDot tone={tone} label={`${label} ${value}`} />}
      <span className="topbar__label">{label}</span>
      <span className="topbar__value">{value}</span>
    </span>
  );
}

function StreamIndicator({
  status,
  lastFrameAt,
}: {
  status: 'connecting' | 'live' | 'reconnecting';
  lastFrameAt: number | null;
}) {
  const tone: Tone = status === 'live' ? 'ok' : status === 'reconnecting' ? 'crit' : 'idle';
  const detail =
    lastFrameAt === null ? 'no frames yet' : formatRelative(new Date(lastFrameAt).toISOString());
  return (
    <span className="topbar__item" role="status" aria-live="polite">
      <StatusDot tone={tone} live={status === 'live'} label={`Live stream ${status}`} />
      <span className="topbar__label">Stream</span>
      <span className="topbar__value">
        {status} · {detail}
      </span>
    </span>
  );
}

function ConnectingState({ status }: { status: 'connecting' | 'live' | 'reconnecting' }) {
  return (
    <section className="panel" aria-label="Connection state">
      <div className="panel__body panel__body--pad">
        <p className="empty">
          <StatusDot tone={status === 'reconnecting' ? 'crit' : 'idle'} label={`Stream ${status}`} />
          {status === 'reconnecting'
            ? 'Cannot reach the Braniac backend. Retrying automatically.'
            : 'Connecting to the Braniac event stream…'}
        </p>
      </div>
    </section>
  );
}
