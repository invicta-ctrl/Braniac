import { useEffect, useState } from 'react';

import type { PublicConfigView } from '../../shared/types/core.js';
import { AdapterList } from '../components/AdapterList.js';
import { EmptyState, Panel } from '../components/primitives.js';
import { fetchJson } from '../lib/useBraniacStream.js';
import type { BraniacState } from '../../shared/types/core.js';

/**
 * Settings: read-only view of the effective local configuration.
 *
 * This slice exposes no editing surface, and the endpoint behind it returns
 * only host/port/interval/threshold values — never environment variables,
 * tokens, or file contents.
 */
export function Settings({ state }: { state: BraniacState }) {
  const [config, setConfig] = useState<PublicConfigView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchJson<PublicConfigView>('/api/config', controller.signal)
      .then((value) => {
        setConfig(value);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : 'Configuration could not be loaded.');
      });
    return () => controller.abort();
  }, []);

  if (error !== null) {
    return (
      <Panel title="Configuration" tone="warn">
        <EmptyState>{error}</EmptyState>
      </Panel>
    );
  }

  if (config === null) {
    return (
      <Panel title="Configuration">
        <EmptyState>Loading configuration…</EmptyState>
      </Panel>
    );
  }

  return (
    <>
      <div className="grid">
        <Panel title="Runtime binding">
          <dl className="kv">
            <dt className="kv__key">Bind host</dt>
            <dd className="kv__value">{config.host}</dd>
            <dt className="kv__key">Port</dt>
            <dd className="kv__value">{config.port}</dd>
            <dt className="kv__key">Exposure</dt>
            <dd className="kv__value">
              {config.loopbackOnly ? 'loopback only' : 'reachable from other machines'}
            </dd>
            <dt className="kv__key">Configuration source</dt>
            <dd className="kv__value">{config.configSource}</dd>
          </dl>
          <p className="note">
            Local overrides belong in <code>config/local.json</code>, which is not tracked by Git.
          </p>
        </Panel>

        <Panel title="Sampling">
          <dl className="kv">
            <dt className="kv__key">Fast interval</dt>
            <dd className="kv__value">{config.sampling.fastIntervalMs} ms</dd>
            <dt className="kv__key">Deep interval</dt>
            <dd className="kv__value">{config.sampling.slowIntervalMs} ms</dd>
            <dt className="kv__key">History retained</dt>
            <dd className="kv__value">{config.sampling.historySamples} samples</dd>
            <dt className="kv__key">Activity retained</dt>
            <dd className="kv__value">{config.sampling.activityLimit} events</dd>
            <dt className="kv__key">Processes listed</dt>
            <dd className="kv__value">{config.sampling.topProcessCount}</dd>
          </dl>
        </Panel>
      </div>

      <div className="grid">
        <Panel title="Attention thresholds">
          <dl className="kv">
            <dt className="kv__key">Memory warn / critical</dt>
            <dd className="kv__value">
              {config.thresholds.memoryWarnPercent}% / {config.thresholds.memoryCriticalPercent}%
            </dd>
            <dt className="kv__key">Commit warn / critical</dt>
            <dd className="kv__value">
              {config.thresholds.commitWarnPercent}% / {config.thresholds.commitCriticalPercent}%
            </dd>
            <dt className="kv__key">Disk warn</dt>
            <dd className="kv__value">{config.thresholds.diskWarnPercent}%</dd>
            <dt className="kv__key">CPU warn</dt>
            <dd className="kv__value">
              {config.thresholds.cpuWarnPercent}% for {config.thresholds.cpuSustainedSamples} samples
            </dd>
            <dt className="kv__key">Release hysteresis</dt>
            <dd className="kv__value">{config.thresholds.hysteresisPercent} points</dd>
            <dt className="kv__key">Stale after</dt>
            <dd className="kv__value">{config.thresholds.staleAfterMs} ms</dd>
          </dl>
        </Panel>

        <Panel title="Adapters">
          <AdapterList adapters={state.adapters} />
          <p className="note">
            Enabled adapters without an implementation report <code>unconfigured</code> rather than a
            status they cannot verify.
          </p>
        </Panel>
      </div>

      <div className="grid">
        <Panel title="Project source">
          <dl className="kv">
            <dt className="kv__key">Astral endpoint</dt>
            <dd className="kv__value">{config.astral.endpoint}</dd>
            <dt className="kv__key">Refresh interval</dt>
            <dd className="kv__value">{config.astral.refreshIntervalMs} ms</dd>
            <dt className="kv__key">Stale after</dt>
            <dd className="kv__value">{config.astral.staleAfterMs} ms</dd>
            <dt className="kv__key">Token variable</dt>
            <dd className="kv__value">
              {config.astral.tokenEnvVar} · {config.astral.tokenConfigured ? 'set' : 'not set'}
            </dd>
          </dl>
          <p className="note">
            The token is read from the environment and never stored in configuration or returned by
            any endpoint. Repositories come from the endpoint&rsquo;s allowed roots.
          </p>
        </Panel>
      </div>
    </>
  );
}
