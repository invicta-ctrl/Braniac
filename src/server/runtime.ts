import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

import type { BraniacConfig } from '../shared/schemas/config.js';
import { eventToLegacyActivity } from '../shared/event-contract.js';
import { createRequestHandler } from './api/routes.js';
import { createStaticSite, type StaticSite } from './api/static.js';
import { SseHub } from './events/sse.js';
import { StateAggregator } from './state/aggregator.js';

/**
 * Assembles the one Braniac runtime: aggregator, SSE hub, and HTTP server.
 *
 * Everything is wired here so tests can build a complete runtime on an
 * ephemeral port and tear it down deterministically.
 */

export interface RuntimeOptions {
  config: BraniacConfig;
  version: string;
  configSource: string;
  /** Directory of the built frontend; omit to run API-only. */
  clientRoot?: string | null;
  /** Injected for tests. */
  aggregator?: StateAggregator;
}

export interface BraniacRuntime {
  readonly server: http.Server;
  readonly aggregator: StateAggregator;
  readonly hub: SseHub;
  readonly site: StaticSite | null;
  /** Address actually bound; null before `listen` resolves. */
  address(): AddressInfo | null;
  listen(): Promise<AddressInfo>;
  close(): Promise<void>;
}

export function createRuntime(options: RuntimeOptions): BraniacRuntime {
  const { config } = options;

  /*
   * Stream attach/detach is only worth logging when it reflects someone
   * starting or stopping watching. Crossing 0<->1 is the right trigger, but on
   * its own it still turns a page-reload cycle into two entries each time, and
   * the activity log is bounded — enough reloads would evict real events. A
   * quiet period between recorded stream events collapses that noise while
   * still capturing a genuine "someone opened Braniac".
   */
  const STREAM_EVENT_QUIET_MS = 30_000;
  let lastStreamEventAt = 0;

  const hub = new SseHub({
    onClientCountChange: (count, previous) => {
      const crossed = (previous === 0 && count > 0) || (previous > 0 && count === 0);
      if (!crossed) return;

      const now = Date.now();
      if (now - lastStreamEventAt < STREAM_EVENT_QUIET_MS) return;
      lastStreamEventAt = now;

      const attached = count > 0;
      aggregator.record({
        type: attached ? 'stream.attached' : 'stream.idle',
        category: 'stream',
        severity: 'info',
        source: { adapterId: 'runtime', origin: 'sse-hub' },
        target: { kind: 'stream', id: 'browser-sse' },
        payload: {
          title: attached ? 'Live stream attached' : 'Live stream idle',
          detail: attached
            ? 'A browser is receiving live telemetry.'
            : 'No browser is currently attached.',
          state: attached ? 'attached' : 'idle',
        },
        dedupeKey: attached ? 'attached' : 'idle',
        dedupeGroup: 'stream.clients',
      });
    },
  });

  const aggregator =
    options.aggregator ??
    new StateAggregator({
      config,
      version: options.version,
      streamClientCount: () => hub.clientCount,
    });

  const site =
    options.clientRoot === null || options.clientRoot === undefined
      ? null
      : createStaticSite(path.resolve(options.clientRoot));

  const server = http.createServer(
    createRequestHandler({ aggregator, hub, config, configSource: options.configSource, site }),
  );

  // Long-lived SSE connections must not be reaped by the default header/request
  // timeouts, while ordinary requests still get a bound.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;
  server.requestTimeout = 0;

  aggregator.onState((state) => hub.broadcast('state', state));
  aggregator.onActivity((event) => {
    // Preserve the existing frame while adding the independently versioned envelope.
    hub.broadcast('activity', eventToLegacyActivity(event));
    hub.broadcast('event', event);
  });

  return {
    server,
    aggregator,
    hub,
    site,
    address() {
      const address = server.address();
      return address !== null && typeof address === 'object' ? address : null;
    },
    async listen() {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => reject(error);
        server.once('error', onError);
        server.listen(config.port, config.host, () => {
          server.removeListener('error', onError);
          resolve();
        });
      });
      await aggregator.start();
      const address = server.address();
      if (address === null || typeof address !== 'object') {
        throw new Error('server did not report a bound address');
      }
      return address;
    },
    async close() {
      aggregator.stop();
      hub.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        // Idle keep-alive sockets would otherwise hold `close` open.
        server.closeIdleConnections();
      });
    },
  };
}
