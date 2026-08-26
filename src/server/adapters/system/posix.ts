import fs from 'node:fs/promises';
import os from 'node:os';

import { boundedExec } from './exec.js';
import { redactErrorMessage, redactProcessName } from './redact.js';
import type { DeepProbeResult, RawProcess } from './deep-probe.js';

/**
 * POSIX deep probe.
 *
 * Braniac is Windows-first for the private alpha, but AGENTS.md requires
 * platform specifics to stay behind clear modules so a later public build is
 * not a rewrite. This path is intentionally conservative: it uses `ps` and
 * `/proc/meminfo` where present and reports anything else as unavailable.
 */

const PROBE_TIMEOUT_MS = 10_000;

export async function probePosix(
  topProcessCount: number,
  primaryPath: string,
): Promise<DeepProbeResult> {
  const notes: string[] = [];
  const [processes, commit, disk] = await Promise.all([
    probeProcesses(topProcessCount, notes),
    probeCommit(notes),
    probeDisk(primaryPath, notes),
  ]);

  return {
    origin: `posix:${os.platform()}`,
    commit,
    disk,
    processes: processes.list,
    processTotalCount: processes.total,
    notes,
  };
}

async function probeProcesses(
  topProcessCount: number,
  notes: string[],
): Promise<{ list: RawProcess[] | null; total: number | null }> {
  const run = await boundedExec('ps', ['-eo', 'pid=,rss=,comm='], {
    timeoutMs: PROBE_TIMEOUT_MS,
  });
  if (!run.ok) {
    notes.push(`processes unavailable: ${run.error ?? 'ps failed'}`);
    return { list: null, total: null };
  }

  const rows: RawProcess[] = [];
  for (const line of run.stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    rows.push({
      pid: Number(match[1]),
      // `ps` reports RSS in kibibytes.
      memoryBytes: Number(match[2]) * 1024,
      name: redactProcessName(match[3]),
      cpuSeconds: null,
    });
  }

  const total = rows.length;
  rows.sort((a, b) => b.memoryBytes - a.memoryBytes);
  return { list: rows.slice(0, topProcessCount), total };
}

async function probeCommit(notes: string[]): Promise<DeepProbeResult['commit']> {
  if (os.platform() !== 'linux') {
    notes.push('commit unavailable: not reported on this platform');
    return null;
  }
  try {
    const meminfo = await fs.readFile('/proc/meminfo', 'utf8');
    const limitKb = readMeminfoKb(meminfo, 'CommitLimit');
    const usedKb = readMeminfoKb(meminfo, 'Committed_AS');
    if (limitKb === null || usedKb === null || limitKb <= 0) {
      notes.push('commit unavailable: incomplete counters');
      return null;
    }
    return { usedBytes: usedKb * 1024, limitBytes: limitKb * 1024 };
  } catch (error) {
    notes.push(`commit unavailable: ${redactErrorMessage(error)}`);
    return null;
  }
}

function readMeminfoKb(meminfo: string, key: string): number | null {
  const match = new RegExp(`^${key}:\\s+(\\d+) kB$`, 'm').exec(meminfo);
  return match ? Number(match[1]) : null;
}

async function probeDisk(
  primaryPath: string,
  notes: string[],
): Promise<DeepProbeResult['disk']> {
  try {
    const stats = await fs.statfs(primaryPath);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
      notes.push('disk unavailable: filesystem reported no capacity');
      return null;
    }
    return { mount: primaryPath, totalBytes, freeBytes };
  } catch (error) {
    notes.push(`disk unavailable: ${redactErrorMessage(error)}`);
    return null;
  }
}
