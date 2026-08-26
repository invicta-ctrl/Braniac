import { boundedExec } from './exec.js';
import { numberOrNull, type DeepProbeResult, type RawProcess } from './deep-probe.js';
import { redactErrorMessage, redactProcessName } from './redact.js';

/**
 * Windows deep probe.
 *
 * One PowerShell invocation returns commit/pagefile pressure, primary-volume
 * headroom, and the top memory consumers. Spawning PowerShell costs roughly
 * 0.5-1s of wall time, so this runs on the slow sampling interval only; the
 * fast loop stays entirely inside `node:os`.
 *
 * The script is a fixed constant. Only the process count is interpolated, and
 * it is coerced to an integer first, so no configuration value can reach the
 * PowerShell parser as code.
 */

const PROBE_TIMEOUT_MS = 20_000;

function buildScript(topCount: number, driveLetter: string): string {
  const count = Math.max(1, Math.min(25, Math.round(topCount)));
  // driveLetter is validated by the caller to be a single A-Z character.
  return [
    '$ErrorActionPreference = "Stop";',
    '$result = [ordered]@{};',
    'try {',
    '  $osInfo = Get-CimInstance -ClassName Win32_OperatingSystem;',
    '  $result.commit = [ordered]@{',
    '    totalKb = [double]$osInfo.TotalVirtualMemorySize;',
    '    freeKb  = [double]$osInfo.FreeVirtualMemory;',
    '  };',
    '} catch { $result.commitError = $_.Exception.Message; }',
    'try {',
    `  $volume = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='${driveLetter}:'";`,
    '  if ($volume) {',
    '    $result.disk = [ordered]@{',
    '      mount = [string]$volume.DeviceID;',
    '      totalBytes = [double]$volume.Size;',
    '      freeBytes = [double]$volume.FreeSpace;',
    '    };',
    '  }',
    '} catch { $result.diskError = $_.Exception.Message; }',
    'try {',
    '  $all = Get-Process -ErrorAction SilentlyContinue;',
    '  $result.processTotalCount = @($all).Count;',
    `  $result.processes = @($all | Sort-Object -Property WorkingSet64 -Descending | Select-Object -First ${count} |`,
    '    ForEach-Object { [ordered]@{ pid = [int]$_.Id; name = [string]$_.ProcessName; ws = [double]$_.WorkingSet64; cpu = $_.CPU } });',
    '} catch { $result.processError = $_.Exception.Message; }',
    '[pscustomobject]$result | ConvertTo-Json -Depth 4 -Compress',
  ].join(' ');
}

interface WindowsProbePayload {
  commit?: { totalKb?: unknown; freeKb?: unknown };
  commitError?: unknown;
  disk?: { mount?: unknown; totalBytes?: unknown; freeBytes?: unknown };
  diskError?: unknown;
  processes?: unknown;
  processTotalCount?: unknown;
  processError?: unknown;
}

export async function probeWindows(
  topProcessCount: number,
  primaryPath: string,
): Promise<DeepProbeResult> {
  const origin = 'windows:cim';
  const notes: string[] = [];
  const driveLetter = extractDriveLetter(primaryPath);

  const run = await boundedExec(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      buildScript(topProcessCount, driveLetter),
    ],
    { timeoutMs: PROBE_TIMEOUT_MS },
  );

  if (!run.ok) {
    return { origin, commit: null, disk: null, processes: null, processTotalCount: null, notes: [run.error ?? 'probe failed'] };
  }

  let payload: WindowsProbePayload;
  try {
    payload = JSON.parse(run.stdout) as WindowsProbePayload;
  } catch (error) {
    return {
      origin,
      commit: null,
      disk: null,
      processes: null,
      processTotalCount: null,
      notes: [`unreadable probe output: ${redactErrorMessage(error)}`],
    };
  }

  return {
    origin,
    commit: parseCommit(payload, notes),
    disk: parseDisk(payload, notes),
    processes: parseProcesses(payload, notes),
    processTotalCount: numberOrNull(payload.processTotalCount),
    notes,
  };
}

function parseCommit(
  payload: WindowsProbePayload,
  notes: string[],
): DeepProbeResult['commit'] {
  if (payload.commitError !== undefined) {
    notes.push(`commit unavailable: ${redactErrorMessage(payload.commitError)}`);
    return null;
  }
  // Win32_OperatingSystem reports virtual memory in kibibytes.
  const totalKb = numberOrNull(payload.commit?.totalKb);
  const freeKb = numberOrNull(payload.commit?.freeKb);
  if (totalKb === null || freeKb === null || totalKb <= 0) {
    notes.push('commit unavailable: incomplete counters');
    return null;
  }
  const limitBytes = totalKb * 1024;
  const usedBytes = Math.max(0, limitBytes - freeKb * 1024);
  return { usedBytes, limitBytes };
}

function parseDisk(payload: WindowsProbePayload, notes: string[]): DeepProbeResult['disk'] {
  if (payload.diskError !== undefined) {
    notes.push(`disk unavailable: ${redactErrorMessage(payload.diskError)}`);
    return null;
  }
  const totalBytes = numberOrNull(payload.disk?.totalBytes);
  const freeBytes = numberOrNull(payload.disk?.freeBytes);
  const mount = typeof payload.disk?.mount === 'string' ? payload.disk.mount : null;
  if (totalBytes === null || freeBytes === null || mount === null || totalBytes <= 0) {
    notes.push('disk unavailable: volume did not report capacity');
    return null;
  }
  return { mount, totalBytes, freeBytes };
}

function parseProcesses(payload: WindowsProbePayload, notes: string[]): RawProcess[] | null {
  if (payload.processError !== undefined) {
    notes.push(`processes unavailable: ${redactErrorMessage(payload.processError)}`);
    return null;
  }
  if (!Array.isArray(payload.processes)) {
    notes.push('processes unavailable: probe returned no list');
    return null;
  }

  const processes: RawProcess[] = [];
  for (const entry of payload.processes) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    const pid = numberOrNull(row.pid);
    const memoryBytes = numberOrNull(row.ws);
    if (pid === null || memoryBytes === null) continue;
    processes.push({
      pid: Math.round(pid),
      name: redactProcessName(row.name),
      memoryBytes,
      cpuSeconds: numberOrNull(row.cpu),
    });
  }
  return processes;
}

/**
 * Volume that Braniac itself runs from, defaulting to C: when the path has no
 * recognizable drive letter. Restricted to a single A-Z character so it can be
 * safely embedded in the probe script.
 */
export function extractDriveLetter(path: string): string {
  const match = /^([A-Za-z]):/.exec(path);
  return (match ? match[1] : 'C').toUpperCase();
}
