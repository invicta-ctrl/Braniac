#!/usr/bin/env node
/**
 * Braniac local lifecycle CLI.
 *
 * Commands: install | start | stop | status | doctor | dev
 *
 * Safety rules this script follows without exception:
 *
 * - it never terminates a process it has not proven Braniac owns. Ownership is
 *   proven either by the runtime record plus a matching pid from the live
 *   `/api/health` response, or by inspecting the command line of that exact
 *   pid. Nothing is ever matched by executable name.
 * - it never deletes, resets, or cleans repository or user data.
 * - `doctor` only inspects; it performs no repair.
 * - no secret or environment value is printed.
 *
 * Plain Node ESM on purpose: `doctor` has to work before anything is built.
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { inspectTokenFile, tokenEnvironment } from './lib/astral-token.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_NODE_MAJOR = 20;
const MIN_NODE_MINOR = 11;

/** Mirrors `src/server/runtime-state.ts`; both sides must agree on this shape. */
const RUNTIME_STATE_PATH = path.join(REPO_ROOT, '.braniac', 'runtime.json');
const SERVER_ENTRY = path.join(REPO_ROOT, 'dist', 'node', 'server', 'index.js');
const CLIENT_ENTRY = path.join(REPO_ROOT, 'dist', 'client', 'index.html');
const LOCAL_CONFIG = path.join(REPO_ROOT, 'config', 'local.json');
const EXAMPLE_CONFIG = path.join(REPO_ROOT, 'config', 'example.json');
const LOG_DIR = path.join(REPO_ROOT, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'braniac.log');
const MAX_LOG_BYTES = 5 * 1024 * 1024;

const ICON = { ok: '[ ok ]', warn: '[warn]', fail: '[fail]', info: '[info]' };

async function main() {
  const command = process.argv[2] ?? 'status';
  switch (command) {
    case 'install':
      return commandInstall();
    case 'start':
      return commandStart();
    case 'stop':
      return commandStop();
    case 'status':
      return commandStatus();
    case 'doctor':
      return commandDoctor();
    case 'dev':
      return commandDev();
    default:
      console.error(`Unknown command: ${command}`);
      console.error('Usage: node scripts/braniac.mjs <install|start|stop|status|doctor|dev>');
      process.exitCode = 2;
      return undefined;
  }
}

/* ------------------------------------------------------------------ install */

async function commandInstall() {
  console.log('Braniac install-local');
  console.log(`  repository: ${REPO_ROOT}`);

  const node = checkNodeVersion();
  console.log(`  ${node.ok ? ICON.ok : ICON.fail} Node ${process.version} (requires >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR})`);
  if (!node.ok) {
    console.error('Install aborted: upgrade Node.js and re-run.');
    process.exitCode = 1;
    return;
  }

  console.log(`  ${ICON.info} installing dependencies (npm install)`);
  const install = await run(npmCommand(), ['install'], { cwd: REPO_ROOT, inherit: true });
  if (install.code !== 0) {
    console.error('Install aborted: npm install failed.');
    process.exitCode = install.code ?? 1;
    return;
  }

  // Idempotent and non-destructive: an existing local config is never rewritten.
  if (fs.existsSync(LOCAL_CONFIG)) {
    console.log(`  ${ICON.ok} config/local.json already exists (left untouched)`);
  } else if (fs.existsSync(EXAMPLE_CONFIG)) {
    fs.copyFileSync(EXAMPLE_CONFIG, LOCAL_CONFIG);
    console.log(`  ${ICON.ok} created config/local.json from config/example.json`);
  } else {
    console.log(`  ${ICON.warn} config/example.json missing; Braniac will use built-in defaults`);
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(RUNTIME_STATE_PATH), { recursive: true });

  console.log(`  ${ICON.info} building (npm run build)`);
  const build = await run(npmCommand(), ['run', 'build'], { cwd: REPO_ROOT, inherit: true });
  if (build.code !== 0) {
    console.error('Install aborted: build failed.');
    process.exitCode = build.code ?? 1;
    return;
  }

  console.log(`  ${ICON.ok} install complete — next: npm run doctor, then npm start`);
}

/* -------------------------------------------------------------------- start */

async function commandStart() {
  const config = readEffectiveConfig();
  const existing = await inspectRuntime(config);

  if (existing.state === 'running') {
    console.log(`${ICON.warn} Braniac is already running (pid ${existing.record.pid}) at ${existing.url}`);
    console.log('Use `npm run stop` first if you want to restart it.');
    return;
  }
  if (existing.state === 'stale-record') {
    console.log(`${ICON.info} clearing stale runtime record for pid ${existing.record.pid}`);
    fs.rmSync(RUNTIME_STATE_PATH, { force: true });
  }
  if (existing.state === 'unowned-port') {
    console.error(
      `${ICON.fail} port ${config.port} on ${config.host} is held by another process. Braniac will not terminate processes it does not own.`,
    );
    console.error('Free the port yourself, or set a different port in config/local.json.');
    process.exitCode = 1;
    return;
  }

  if (!fs.existsSync(SERVER_ENTRY) || !fs.existsSync(CLIENT_ENTRY)) {
    console.log(`${ICON.info} build output missing; running npm run build`);
    const build = await run(npmCommand(), ['run', 'build'], { cwd: REPO_ROOT, inherit: true });
    if (build.code !== 0) {
      console.error(`${ICON.fail} build failed; cannot start.`);
      process.exitCode = build.code ?? 1;
      return;
    }
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  rotateLogIfLarge();
  fs.appendFileSync(LOG_FILE, `\n--- braniac start ${new Date().toISOString()} ---\n`, 'utf8');

  spawnDetachedRuntime(config);

  const url = `http://${config.host}:${config.port}`;
  const health = await waitForHealth(url, 20000);
  if (health === null) {
    console.error(`${ICON.fail} Braniac did not become healthy within 20s.`);
    console.error(`Last log lines (${path.relative(REPO_ROOT, LOG_FILE)}):`);
    for (const line of tailLog(15)) console.error(`  ${line}`);
    process.exitCode = 1;
    return;
  }

  console.log(`${ICON.ok} Braniac running at ${url}`);
  console.log(`  pid ${health.pid} · status ${health.status} · version ${health.version}`);
  console.log(`  logs: ${path.relative(REPO_ROOT, LOG_FILE)}`);
}

/* --------------------------------------------------------------------- stop */

async function commandStop() {
  const config = readEffectiveConfig();
  const runtime = await inspectRuntime(config);

  if (runtime.state === 'not-running') {
    console.log(`${ICON.info} Braniac is not running.`);
    return;
  }
  if (runtime.state === 'unowned-port') {
    console.error(
      `${ICON.fail} port ${config.port} is held by a process Braniac does not own. Refusing to stop it.`,
    );
    process.exitCode = 1;
    return;
  }
  if (runtime.state === 'stale-record') {
    console.log(`${ICON.info} runtime record referenced pid ${runtime.record.pid}, which is gone. Clearing it.`);
    fs.rmSync(RUNTIME_STATE_PATH, { force: true });
    return;
  }
  if (runtime.state === 'unverified') {
    console.error(
      `${ICON.fail} pid ${runtime.record.pid} is alive but could not be verified as the Braniac runtime.`,
    );
    console.error('Refusing to terminate an unverified process. Inspect it manually and stop it yourself.');
    process.exitCode = 1;
    return;
  }

  const { pid } = runtime.record;
  console.log(`${ICON.info} stopping Braniac pid ${pid} (${runtime.ownership})`);
  const stopped = await terminatePid(pid);
  if (!stopped) {
    console.error(`${ICON.fail} pid ${pid} did not exit.`);
    process.exitCode = 1;
    return;
  }

  fs.rmSync(RUNTIME_STATE_PATH, { force: true });
  console.log(`${ICON.ok} Braniac stopped.`);
}

/* ------------------------------------------------------------------- status */

async function commandStatus() {
  const config = readEffectiveConfig();
  const runtime = await inspectRuntime(config);
  const url = `http://${config.host}:${config.port}`;

  switch (runtime.state) {
    case 'running': {
      const health = runtime.health;
      console.log(`${ICON.ok} running — ${url}`);
      console.log(`  pid ${health.pid} · status ${health.status} · uptime ${health.uptimeSeconds}s`);
      console.log(`  version ${health.version} · contract ${health.contractVersion}`);
      console.log(`  attention items: ${health.attentionCount} · stream clients: ${health.streamClients}`);
      for (const adapter of health.adapters) {
        console.log(`  adapter ${adapter.id}: ${adapter.status}`);
      }
      return;
    }
    case 'stale-record':
      console.log(`${ICON.warn} not running (stale runtime record for pid ${runtime.record.pid})`);
      return;
    case 'unverified':
      console.log(`${ICON.warn} pid ${runtime.record.pid} is alive but is not answering as Braniac`);
      return;
    case 'unowned-port':
      console.log(`${ICON.warn} port ${config.port} is in use by a process Braniac does not own`);
      return;
    default:
      console.log(`${ICON.info} not running — expected at ${url}`);
  }
}

/* ------------------------------------------------------------------- doctor */

async function commandDoctor() {
  const results = [];
  const add = (level, name, detail) => results.push({ level, name, detail });

  const node = checkNodeVersion();
  add(
    node.ok ? 'ok' : 'fail',
    'Node runtime',
    `${process.version} on ${os.platform()} ${os.release()} (requires >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR})`,
  );

  const hasModules = fs.existsSync(path.join(REPO_ROOT, 'node_modules'));
  add(
    hasModules ? 'ok' : 'fail',
    'Dependencies',
    hasModules ? 'node_modules present' : 'node_modules missing — run npm run install-local',
  );

  const serverBuilt = fs.existsSync(SERVER_ENTRY);
  const clientBuilt = fs.existsSync(CLIENT_ENTRY);
  add(
    serverBuilt && clientBuilt ? 'ok' : 'warn',
    'Build output',
    `server ${serverBuilt ? 'present' : 'missing'}, frontend ${clientBuilt ? 'present' : 'missing'}${
      serverBuilt && clientBuilt ? '' : ' — run npm run build'
    }`,
  );

  const configReport = describeConfig();
  add(configReport.level, 'Configuration', configReport.detail);

  // Credential binding: status and reason only, never the value.
  const cfgForToken = readEffectiveConfig();
  const tokenInfo = inspectTokenFile(REPO_ROOT, cfgForToken.astral?.tokenFile ?? null);
  const tokenLevel =
    tokenInfo.status === 'ok'
      ? 'ok'
      : tokenInfo.status === 'not-configured'
        ? 'info'
        : tokenInfo.status === 'unsafe-location'
          ? 'fail'
          : 'warn';
  add(tokenLevel, 'Astral credential', tokenInfo.detail);

  const config = readEffectiveConfig();
  const runtime = await inspectRuntime(config);
  const portFree = await isPortFree(config.host, config.port);

  if (runtime.state === 'running') {
    add('ok', 'Port', `${config.host}:${config.port} owned by Braniac pid ${runtime.record.pid}`);
    add(
      runtime.health.status === 'healthy' ? 'ok' : 'warn',
      'Braniac runtime',
      `status ${runtime.health.status}, uptime ${runtime.health.uptimeSeconds}s, ${runtime.health.streamClients} stream client(s)`,
    );
    for (const adapter of runtime.health.adapters) {
      const level =
        adapter.status === 'healthy'
          ? 'ok'
          : adapter.status === 'degraded' || adapter.status === 'offline'
            ? 'warn'
            : 'info';
      add(level, `Adapter: ${adapter.id}`, adapter.status);
    }
  } else {
    add(
      portFree ? 'ok' : 'warn',
      'Port',
      portFree
        ? `${config.host}:${config.port} is available`
        : `${config.host}:${config.port} is in use by a process Braniac does not own`,
    );
    add('info', 'Braniac runtime', `not running (${runtime.state})`);
    const probe = await probeSystemSource();
    add(probe.level, 'System adapter source', probe.detail);
  }

  add(
    'info',
    'Runtime state file',
    fs.existsSync(RUNTIME_STATE_PATH)
      ? path.relative(REPO_ROOT, RUNTIME_STATE_PATH)
      : 'none (Braniac has not started, or stopped cleanly)',
  );

  console.log('Braniac doctor');
  for (const result of results) {
    console.log(`  ${ICON[result.level] ?? ICON.info} ${result.name}: ${result.detail}`);
  }

  const failures = results.filter((result) => result.level === 'fail');
  const warnings = results.filter((result) => result.level === 'warn');
  console.log(
    `\n${failures.length} failure(s), ${warnings.length} warning(s). Doctor is diagnostic only; nothing was changed.`,
  );
  if (failures.length > 0) process.exitCode = 1;
}

/** Confirms a platform telemetry source exists without starting the runtime. */
async function probeSystemSource() {
  if (os.platform() !== 'win32') {
    const ps = await run('ps', ['-eo', 'pid='], { timeout: 8000 });
    return ps.code === 0
      ? { level: 'ok', detail: 'ps is available for process telemetry' }
      : { level: 'warn', detail: 'ps is unavailable; process telemetry will be degraded' };
  }
  const probe = await run(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize'],
    { timeout: 20000 },
  );
  return probe.code === 0
    ? { level: 'ok', detail: 'PowerShell CIM query succeeded' }
    : { level: 'warn', detail: 'PowerShell CIM query failed; commit/disk/process data will be degraded' };
}

/* ---------------------------------------------------------------------- dev */

async function commandDev() {
  const build = await run(npmCommand(), ['run', 'build:server'], { cwd: REPO_ROOT, inherit: true });
  if (build.code !== 0) {
    process.exitCode = build.code ?? 1;
    return;
  }

  // The backend serves the API on its configured port; Vite serves the UI with
  // HMR on 7411 and proxies `/api` back to the backend, so there is still only
  // one origin from the browser's point of view.
  console.log('Starting backend and Vite dev server. Press Ctrl+C to stop both.');
  console.log('  UI with hot reload: http://127.0.0.1:7411');
  const backend = spawn(process.execPath, [SERVER_ENTRY], { cwd: REPO_ROOT, stdio: 'inherit' });
  const frontend = spawn(npmCommand(), ['exec', '--', 'vite'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const shutdown = () => {
    backend.kill();
    frontend.kill();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  backend.on('exit', (code) => {
    frontend.kill();
    process.exitCode = code ?? 0;
  });
}

/* ------------------------------------------------------------------ helpers */

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return { ok: major > MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR) };
}

function npmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

/** Effective host/port, matching the server's precedence: file then env. */
function readEffectiveConfig() {
  let host = '127.0.0.1';
  let port = 7410;
  let astral = {};
  const file = process.env.BRANIAC_CONFIG
    ? path.resolve(REPO_ROOT, process.env.BRANIAC_CONFIG)
    : LOCAL_CONFIG;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof parsed.host === 'string' && parsed.host.trim() !== '') host = parsed.host.trim();
    if (Number.isInteger(parsed.port)) port = parsed.port;
    if (parsed.astral && typeof parsed.astral === 'object') astral = parsed.astral;
  } catch {
    // Missing or invalid local config: the built-in defaults apply, and
    // `doctor` reports the problem separately.
  }
  if (process.env.BRANIAC_HOST) host = process.env.BRANIAC_HOST;
  if (process.env.BRANIAC_PORT && Number.isInteger(Number(process.env.BRANIAC_PORT))) {
    port = Number(process.env.BRANIAC_PORT);
  }
  return { host, port, astral };
}

function describeConfig() {
  const relative = path.relative(REPO_ROOT, LOCAL_CONFIG).replace(/\\/g, '/');
  if (!fs.existsSync(LOCAL_CONFIG)) {
    return { level: 'warn', detail: `${relative} not found; built-in defaults apply` };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(LOCAL_CONFIG, 'utf8'));
    const host = typeof parsed.host === 'string' ? parsed.host : '127.0.0.1';
    const loopback = host === 'localhost' || host === '::1' || host.startsWith('127.');
    return {
      level: loopback ? 'ok' : 'warn',
      detail: `${relative} parsed; binds ${host}:${parsed.port ?? 7410}${loopback ? ' (loopback)' : ' (NOT loopback)'}`,
    };
  } catch (error) {
    return { level: 'fail', detail: `${relative} is not valid JSON (${error.message.split('\n')[0]})` };
  }
}

function readRuntimeRecord() {
  try {
    const record = JSON.parse(fs.readFileSync(RUNTIME_STATE_PATH, 'utf8'));
    return record.kind === 'braniac-runtime' && Number.isInteger(record.pid) ? record : null;
  } catch {
    return null;
  }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * Determine what, if anything, is running.
 *
 * `running` requires proof of ownership: either the live health endpoint
 * reports the same pid the record claims, or the OS reports that exact pid's
 * command line running the Braniac server entry.
 */
async function inspectRuntime(config) {
  const record = readRuntimeRecord();
  const url = `http://${config.host}:${config.port}`;
  const health = await fetchHealth(url, 2500);

  if (record !== null && health !== null && health.pid === record.pid) {
    return { state: 'running', record, health, url, ownership: 'verified via /api/health' };
  }
  if (record === null) {
    if (health !== null) {
      // Something is answering the Braniac API without a record we wrote.
      return { state: 'unowned-port', record: null, url };
    }
    return (await isPortFree(config.host, config.port))
      ? { state: 'not-running', record: null, url }
      : { state: 'unowned-port', record: null, url };
  }
  if (!isPidAlive(record.pid)) {
    return { state: 'stale-record', record, url };
  }

  const verified = await verifyPidIsBraniac(record.pid);
  return verified
    ? { state: 'running', record, health: health ?? offlineHealth(record), url, ownership: 'verified via process command line' }
    : { state: 'unverified', record, url };
}

function offlineHealth(record) {
  return {
    pid: record.pid,
    status: 'degraded',
    uptimeSeconds: 0,
    version: record.appVersion ?? 'unknown',
    contractVersion: 'unknown',
    attentionCount: 0,
    streamClients: 0,
    adapters: [],
  };
}

/** Confirm one exact pid is running the Braniac server entry point. */
async function verifyPidIsBraniac(pid) {
  if (os.platform() !== 'win32') {
    const result = await run('ps', ['-p', String(pid), '-o', 'args='], { timeout: 8000 });
    return result.code === 0 && result.stdout.includes(path.join('dist', 'node', 'server', 'index.js'));
  }
  const result = await run(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`,
    ],
    { timeout: 20000 },
  );
  if (result.code !== 0) return false;
  const commandLine = result.stdout.replace(/\//g, '\\').toLowerCase();
  return commandLine.includes(SERVER_ENTRY.toLowerCase());
}

/** SIGTERM, then escalate to SIGKILL for that one pid only. */
async function terminatePid(pid) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if (error.code === 'ESRCH') return true;
    throw error;
  }

  for (let attempt = 0; attempt < 25; attempt += 1) {
    await delay(200);
    if (!isPidAlive(pid)) return true;
  }

  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if (error.code === 'ESRCH') return true;
  }
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await delay(200);
    if (!isPidAlive(pid)) return true;
  }
  return false;
}

async function fetchHealth(url, timeoutMs) {
  try {
    const response = await fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body = await response.json();
    return typeof body?.pid === 'number' ? body : null;
  } catch {
    return null;
  }
}

async function waitForHealth(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const health = await fetchHealth(url, 1500);
    if (health !== null) return health;
    await delay(400);
  }
  return null;
}

function isPortFree(host, port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, host);
  });
}

/**
 * Launch the Braniac runtime as an independent, fully detached process.
 *
 * No stdio is inherited: the runtime writes its own log through
 * `BRANIAC_LOG_FILE` rather than having its output redirected by this
 * launcher, which keeps the launcher's own streams out of the runtime.
 *
 * Windows caveat: `CreateProcess` duplicates every inheritable handle the
 * caller holds, so if this CLI is itself started by another process that pipes
 * its output, that pipe also reaches the runtime and will not report
 * end-of-output until Braniac stops. Running the CLI directly — which is what
 * `npm start` does — is unaffected.
 */
function spawnDetachedRuntime(config) {
  /*
   * The Astral credential is injected here and nowhere else: read from the
   * protected file at launch and handed to this one child process. It is never
   * logged, persisted, or exported to the user environment, so it cannot leak
   * into other processes or survive the runtime it belongs to.
   */
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: REPO_ROOT,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      BRANIAC_LOG_FILE: LOG_FILE,
      ...tokenEnvironment(REPO_ROOT, config),
    },
  });
  child.unref();
}

function rotateLogIfLarge() {
  try {
    if (fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    }
  } catch {
    // No log yet, or it is not rotatable: appending is still safe.
  }
}

function tailLog(lines) {
  try {
    return fs.readFileSync(LOG_FILE, 'utf8').trimEnd().split(/\r?\n/).slice(-lines);
  } catch {
    return ['(no log output)'];
  }
}

function run(file, args, options = {}) {
  return new Promise((resolve) => {
    if (options.inherit === true) {
      const child = spawn(file, args, {
        cwd: options.cwd ?? REPO_ROOT,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
      child.on('error', () => resolve({ code: 1, stdout: '', stderr: '' }));
      child.on('exit', (code) => resolve({ code: code ?? 1, stdout: '', stderr: '' }));
      return;
    }
    execFile(
      file,
      args,
      {
        cwd: options.cwd ?? REPO_ROOT,
        timeout: options.timeout ?? 15000,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        resolve({
          code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
        });
      },
    );
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

await main();
