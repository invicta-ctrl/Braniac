import fs from 'node:fs';
import path from 'node:path';

import { isLoopbackHost } from '../shared/schemas/config.js';
import { loadConfig, resolveRepoRoot } from './config/load.js';
import { log } from './log.js';
import { createRuntime } from './runtime.js';
import { clearRuntimeState, writeRuntimeState } from './runtime-state.js';

/**
 * Braniac process entry point.
 *
 * Responsibilities kept here and nowhere else: read configuration, record
 * process ownership, bind the port with a clear message on collision, and shut
 * down deterministically on a signal.
 */

const APP_VERSION = readAppVersion();

async function main(): Promise<void> {
  const repoRoot = resolveRepoRoot();
  const loaded = loadConfig({ repoRoot });

  for (const warning of loaded.warnings) log.warn(`config: ${warning}`);
  if (loaded.errors.length > 0) {
    for (const error of loaded.errors) log.error(`config: ${error}`);
    log.error('refusing to start with an invalid configuration');
    process.exitCode = 78; // EX_CONFIG
    return;
  }

  const { config } = loaded;
  if (!isLoopbackHost(config.host)) {
    log.warn('binding to a non-loopback address', { host: config.host });
  }

  const clientRoot = path.join(repoRoot, 'dist', 'client');
  const runtime = createRuntime({
    config,
    version: APP_VERSION,
    configSource: loaded.source,
    clientRoot,
  });

  /*
   * The ownership record is written before the listener comes up, not after.
   * `listen()` also takes the first telemetry sample, which spawns a platform
   * probe and can take about a second; during that window the health endpoint
   * already answers. A record written afterwards would leave `status`/`stop`
   * briefly seeing a live Braniac with no owner, and refusing to act on it.
   */
  writeRuntimeState(repoRoot, {
    pid: process.pid,
    host: config.host,
    port: config.port,
    startedAt: new Date().toISOString(),
    repoRoot,
    nodeVersion: process.version,
    appVersion: APP_VERSION,
  });

  try {
    await runtime.listen();
  } catch (error) {
    // Never leave a record behind for a process that failed to bind.
    clearRuntimeState(repoRoot, process.pid);
    reportListenFailure(error, config.host, config.port);
    process.exitCode = 1;
    return;
  }

  log.info('braniac listening', {
    url: `http://${config.host}:${config.port}`,
    pid: process.pid,
    config: loaded.source,
    frontend: runtime.site?.available === true ? 'built' : 'missing (run npm run build)',
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('braniac stopping', { signal });
    clearRuntimeState(repoRoot, process.pid);
    void runtime.close().then(() => process.exit(0));
    // Do not hang forever if a socket refuses to close.
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  // Windows `taskkill` without /F delivers a close event rather than a signal.
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
  process.on('SIGHUP', () => shutdown('SIGHUP'));
}

interface ListenErrorLike {
  code?: string;
}

function reportListenFailure(error: unknown, host: string, port: number): void {
  const code = (error as ListenErrorLike).code;
  if (code === 'EADDRINUSE') {
    log.error(`port ${port} on ${host} is already in use`, {
      hint: 'run `npm run status` to check whether Braniac already owns it',
    });
    return;
  }
  if (code === 'EACCES') {
    log.error(`permission denied binding ${host}:${port}`);
    return;
  }
  log.error('failed to start listener', { code: code ?? 'unknown' });
}

function readAppVersion(): string {
  try {
    const pkgPath = path.join(resolveRepoRoot(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

void main();
