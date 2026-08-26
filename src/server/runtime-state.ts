import fs from 'node:fs';
import path from 'node:path';

/**
 * Ownership record for the running Braniac process.
 *
 * `scripts/braniac.mjs` reads this file to implement `stop`/`status` without
 * ever matching on an executable name. Both sides must agree on this shape;
 * the reader lives in `scripts/braniac.mjs`.
 *
 * The file lives under `.braniac/`, which is git-ignored runtime state.
 */

export const RUNTIME_STATE_DIR = '.braniac';
export const RUNTIME_STATE_FILE = 'runtime.json';

export interface RuntimeOwnershipRecord {
  /** Schema marker so a stale/foreign file is never trusted. */
  kind: 'braniac-runtime';
  version: number;
  pid: number;
  host: string;
  port: number;
  startedAt: string;
  /** Repository root the process was started from. */
  repoRoot: string;
  nodeVersion: string;
  appVersion: string;
}

/**
 * Location of the ownership record.
 *
 * `BRANIAC_STATE_DIR` redirects it so a secondary instance — a browser smoke
 * run, or a debugging copy on another port — cannot overwrite the record that
 * describes the operator's real running Braniac.
 */
export function runtimeStatePath(repoRoot: string): string {
  const override = process.env.BRANIAC_STATE_DIR?.trim();
  const directory =
    override !== undefined && override !== ''
      ? path.resolve(repoRoot, override)
      : path.join(repoRoot, RUNTIME_STATE_DIR);
  return path.join(directory, RUNTIME_STATE_FILE);
}

export function writeRuntimeState(repoRoot: string, record: Omit<RuntimeOwnershipRecord, 'kind' | 'version'>): string {
  const target = runtimeStatePath(repoRoot);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const payload: RuntimeOwnershipRecord = { kind: 'braniac-runtime', version: 1, ...record };
  fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return target;
}

/**
 * Remove the ownership record, but only when it still describes this process.
 * A crashed-and-restarted Braniac must never delete the live instance's record.
 */
export function clearRuntimeState(repoRoot: string, pid: number): void {
  const target = runtimeStatePath(repoRoot);
  try {
    const raw = JSON.parse(fs.readFileSync(target, 'utf8')) as Partial<RuntimeOwnershipRecord>;
    if (raw.kind === 'braniac-runtime' && raw.pid === pid) {
      fs.rmSync(target, { force: true });
    }
  } catch {
    // No record, unreadable record, or a record we do not own: leave it alone.
  }
}
