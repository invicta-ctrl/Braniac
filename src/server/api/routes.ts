import type { IncomingMessage, ServerResponse } from 'node:http';

import { ADAPTER_REGISTRY } from '../adapters/registry.js';
import type { BraniacConfig } from '../../shared/schemas/config.js';
import { isLoopbackHost } from '../../shared/schemas/config.js';
import type { PublicConfigView } from '../../shared/types/core.js';
import type { SseHub } from '../events/sse.js';
import { log } from '../log.js';
import type { StateAggregator } from '../state/aggregator.js';
import type { StaticSite } from './static.js';

/**
 * Braniac HTTP surface.
 *
 * Four normalized endpoints plus the static frontend. Every payload is built
 * from the shared contracts, so no provider-native shape and no environment
 * value can reach the browser.
 */

export interface RouterOptions {
  aggregator: StateAggregator;
  hub: SseHub;
  config: BraniacConfig;
  configSource: string;
  site: StaticSite | null;
}

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

export function createRequestHandler(options: RouterOptions): RequestHandler {
  const { aggregator, hub, config, site } = options;

  return (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;

    // Read-only surface for this slice; nothing mutates server state over HTTP.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' });
      return;
    }

    try {
      switch (pathname) {
        case '/api/health':
          sendJson(res, 200, aggregator.getHealth());
          return;
        case '/api/state':
          sendJson(res, 200, aggregator.getState());
          return;
        case '/api/system': {
          const snapshot = aggregator.getSystemSnapshot();
          if (snapshot === null) {
            sendJson(res, 503, {
              error: 'system_adapter_disabled',
              detail: 'The system adapter is disabled in configuration.',
            });
            return;
          }
          sendJson(res, 200, snapshot);
          return;
        }
        case '/api/projects':
          sendJson(res, 200, { projects: aggregator.getProjects() });
          return;
        case '/api/config':
          sendJson(res, 200, buildPublicConfig(config, options.configSource));
          return;
        case '/api/events':
          if (req.method === 'HEAD') {
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            res.end();
            return;
          }
          hub.attach(req, res, { event: 'state', data: aggregator.getState() });
          return;
        default:
          break;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not_found' });
        return;
      }

      if (site !== null) {
        site.serve(pathname, res).then(
          (served) => {
            if (!served) sendNoBuild(res, site.available);
          },
          (error: unknown) => {
            log.error('static asset read failed', { path: pathname });
            void error;
            sendJson(res, 500, { error: 'internal_error' });
          },
        );
        return;
      }

      sendNoBuild(res, false);
    } catch (error) {
      // Never leak a stack trace or a path to the browser.
      log.error('request handler failed', {
        path: pathname,
        reason: error instanceof Error ? error.name : 'unknown',
      });
      sendJson(res, 500, { error: 'internal_error' });
    }
  };
}

export function buildPublicConfig(config: BraniacConfig, configSource: string): PublicConfigView {
  return {
    host: config.host,
    port: config.port,
    loopbackOnly: isLoopbackHost(config.host),
    sampling: { ...config.sampling },
    thresholds: { ...config.thresholds },
    adapters: ADAPTER_REGISTRY.map((descriptor) => ({
      id: descriptor.id,
      label: descriptor.label,
      enabled: config.adapters[descriptor.id],
      required: descriptor.required,
    })),
    astral: {
      endpoint: config.astral.endpoint,
      tokenEnvVar: config.astral.tokenEnvVar,
      // Presence only. The value never leaves the process.
      tokenConfigured: (process.env[config.astral.tokenEnvVar] ?? '') !== '',
      refreshIntervalMs: config.astral.refreshIntervalMs,
      staleAfterMs: config.astral.staleAfterMs,
    },
    configSource,
  };
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendNoBuild(res: ServerResponse, buildExists: boolean): void {
  const message = buildExists
    ? 'Not found.'
    : 'Braniac frontend build not found. Run: npm run build';
  res.writeHead(buildExists ? 404 : 503, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(message);
}
