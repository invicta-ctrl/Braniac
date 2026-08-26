/**
 * Minimal structured logger.
 *
 * Deliberately quiet: Braniac samples continuously, so per-sample logging would
 * produce a runaway log. Only lifecycle events and genuine errors are written,
 * and no configuration value that could be sensitive is ever printed.
 */

import fs from 'node:fs';

export type LogLevel = 'info' | 'warn' | 'error';

const LEVEL_RANK: Record<LogLevel, number> = { info: 0, warn: 1, error: 2 };

/**
 * Optional log file.
 *
 * `start` launches Braniac fully detached with no inherited stdio handles —
 * on Windows a detached child that keeps a console handle blocks any piped
 * caller from ever seeing end-of-output. The runtime therefore writes its own
 * log rather than having its stdout redirected by the launcher.
 */
const LOG_FILE = process.env.BRANIAC_LOG_FILE?.trim() || null;

function appendToFile(line: string): void {
  if (LOG_FILE === null) return;
  try {
    fs.appendFileSync(LOG_FILE, `${line}\n`, 'utf8');
  } catch {
    // A log that cannot be written must never take the runtime down.
  }
}

function minimumLevel(): LogLevel {
  const raw = process.env.BRANIAC_LOG_LEVEL?.trim().toLowerCase();
  return raw === 'warn' || raw === 'error' ? raw : 'info';
}

function write(level: LogLevel, message: string, fields?: Record<string, unknown>): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[minimumLevel()]) return;

  const parts = [new Date().toISOString(), level.toUpperCase().padEnd(5), message];
  if (fields !== undefined) {
    const rendered = Object.entries(fields)
      .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join(' ');
    if (rendered !== '') parts.push(rendered);
  }

  const line = parts.join(' ');
  appendToFile(line);
  if (level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const log = {
  info: (message: string, fields?: Record<string, unknown>) => write('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => write('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => write('error', message, fields),
};
