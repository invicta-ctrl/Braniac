import os from 'node:os';

import {
  buildSourceMetadata,
  computeFreshness,
  type SourceMetadataInput,
} from '../../../shared/freshness.js';
import { deriveAdapterStatus } from '../../../shared/state-contract.js';
import type {
  AdapterHealth,
  FreshnessState,
  HostDescriptor,
  ProcessSnapshot,
  ProcessSummary,
  SystemMetric,
  SystemSnapshot,
} from '../../../shared/types/core.js';
import { cpuUsagePercent, percentOf, readCpuTicks, type CpuTicksSnapshot } from './cpu.js';
import type { DeepProbeResult } from './deep-probe.js';
import { GpuProbe, type GpuSample } from './gpu.js';
import { probePosix } from './posix.js';
import { redactErrorMessage, redactProcessName } from './redact.js';
import { probeWindows } from './windows.js';

/**
 * The required real system adapter.
 *
 * Two sampling tiers, both driven by the aggregator's single set of timers:
 *
 * - fast: `node:os` only. No process spawn, negligible cost, drives CPU/RAM.
 * - deep: one platform probe per slow tick for commit, disk, processes, GPU.
 *
 * The adapter keeps the last successful deep result so a transient probe
 * failure degrades freshness instead of blanking the screen. Cached values are
 * always labelled `cached`/`stale`, never `live`.
 */

export interface SystemAdapterOptions {
  enabled: boolean;
  topProcessCount: number;
  /** Age at which the cheap `node:os` sample stops counting as usable. */
  staleAfterMs: number;
  /** Age at which the deep probe result stops counting as usable. */
  deepStaleAfterMs: number;
  /** Interval the deep probe runs at, used to distinguish live from cached. */
  deepIntervalMs: number;
  /** Path whose volume is reported as the primary disk. */
  primaryPath: string;
  /** Injected for tests; defaults to the real platform probe. */
  deepProbe?: (topProcessCount: number, primaryPath: string) => Promise<DeepProbeResult>;
  /** Injected for tests; defaults to the real GPU probe. */
  gpuProbe?: { sample(): Promise<GpuSample | null>; unavailableReason: string | null };
}

interface FastSample {
  at: number;
  cpuPercent: number | null;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  uptimeSeconds: number;
}

export const SYSTEM_ADAPTER_ID = 'system';

export class SystemAdapter {
  readonly id = SYSTEM_ADAPTER_ID;
  readonly label = 'System telemetry';
  readonly required = true;

  private readonly options: SystemAdapterOptions;
  private readonly gpu: NonNullable<SystemAdapterOptions['gpuProbe']>;
  private readonly runDeepProbe: NonNullable<SystemAdapterOptions['deepProbe']>;

  private previousTicks: CpuTicksSnapshot | null = null;
  private fast: FastSample | null = null;
  private deep: { at: number; result: DeepProbeResult } | null = null;
  private gpuSample: { at: number; sample: GpuSample } | null = null;

  private lastSuccessAt: number | null = null;
  private lastErrorAt: number | null = null;
  private lastError: string | null = null;
  private deepDegraded = false;

  constructor(options: SystemAdapterOptions) {
    this.options = options;
    this.runDeepProbe =
      options.deepProbe ?? (os.platform() === 'win32' ? probeWindows : probePosix);
    this.gpu = options.gpuProbe ?? new GpuProbe();
  }

  get enabled(): boolean {
    return this.options.enabled;
  }

  /** Cheap in-process sample. Safe to call on a short interval. */
  sampleFast(now: number): void {
    if (!this.options.enabled) return;
    try {
      const ticks = readCpuTicks();
      const cpuPercent = cpuUsagePercent(this.previousTicks, ticks);
      this.previousTicks = ticks;

      const memoryTotalBytes = os.totalmem();
      this.fast = {
        at: now,
        cpuPercent,
        memoryUsedBytes: Math.max(0, memoryTotalBytes - os.freemem()),
        memoryTotalBytes,
        uptimeSeconds: Math.round(os.uptime()),
      };
      this.lastSuccessAt = now;
      this.lastError = null;
    } catch (error) {
      this.lastErrorAt = now;
      this.lastError = redactErrorMessage(error);
    }
  }

  /** Expensive out-of-process sample. Only called on the slow interval. */
  async sampleDeep(now: number): Promise<void> {
    if (!this.options.enabled) return;

    try {
      const result = await this.runDeepProbe(this.options.topProcessCount, this.options.primaryPath);
      const producedNothing =
        result.commit === null && result.disk === null && result.processes === null;
      this.deep = { at: now, result };
      this.deepDegraded = producedNothing;
      if (producedNothing) {
        this.lastErrorAt = now;
        this.lastError = result.notes[0] ?? 'deep probe returned no data';
      }
    } catch (error) {
      this.deepDegraded = true;
      this.lastErrorAt = now;
      this.lastError = redactErrorMessage(error);
    }

    const gpuSample = await this.gpu.sample();
    if (gpuSample !== null) {
      this.gpuSample = { at: now, sample: gpuSample };
    }
  }

  /** Normalized view of everything currently known. Never throws. */
  buildSnapshot(now: number): SystemSnapshot | null {
    if (!this.options.enabled) return null;

    const metrics: SystemMetric[] = [];
    const fastMeta = (origin: string, note: string | null = null): SourceMetadataInput => ({
      adapterId: this.id,
      origin,
      collectedAt: this.fast === null ? null : new Date(this.fast.at).toISOString(),
      now,
      staleAfterMs: this.options.staleAfterMs,
      fromCurrentSample: this.fast !== null && now - this.fast.at <= this.options.staleAfterMs / 2,
      note,
    });

    metrics.push({
      id: 'cpu.usage',
      label: 'CPU load',
      unit: 'percent',
      value: this.fast?.cpuPercent ?? null,
      total: 100,
      percent: this.fast?.cpuPercent ?? null,
      available: this.fast?.cpuPercent != null,
      source: buildSourceMetadata(
        fastMeta(
          'node:os',
          this.fast?.cpuPercent == null ? 'awaiting a second sample to derive a delta' : null,
        ),
      ),
    });

    metrics.push({
      id: 'cpu.count',
      label: 'Logical processors',
      unit: 'count',
      value: this.hostDescriptor().cpuCount,
      total: null,
      percent: null,
      available: this.hostDescriptor().cpuCount !== null,
      source: buildSourceMetadata(fastMeta('node:os')),
    });

    const memoryPercent = this.fast
      ? percentOf(this.fast.memoryUsedBytes, this.fast.memoryTotalBytes)
      : null;
    metrics.push({
      id: 'memory.physical',
      label: 'Physical memory',
      unit: 'bytes',
      value: this.fast?.memoryUsedBytes ?? null,
      total: this.fast?.memoryTotalBytes ?? null,
      percent: memoryPercent,
      available: this.fast !== null,
      source: buildSourceMetadata(fastMeta('node:os')),
    });

    metrics.push({
      id: 'system.uptime',
      label: 'System uptime',
      unit: 'seconds',
      value: this.fast?.uptimeSeconds ?? null,
      total: null,
      percent: null,
      available: this.fast !== null,
      source: buildSourceMetadata(fastMeta('node:os')),
    });

    this.appendDeepMetrics(metrics, now);
    this.appendGpuMetrics(metrics, now);

    return {
      collectedAt: new Date(this.fast?.at ?? now).toISOString(),
      freshness: this.freshness(now),
      host: this.hostDescriptor(),
      metrics,
      processes: this.buildProcessSnapshot(now),
    };
  }

  health(now: number): AdapterHealth {
    const freshness = this.freshness(now);
    return {
      id: this.id,
      label: this.label,
      status: this.status(freshness),
      freshness,
      required: this.required,
      lastSuccessAt: this.lastSuccessAt === null ? null : new Date(this.lastSuccessAt).toISOString(),
      lastErrorAt: this.lastErrorAt === null ? null : new Date(this.lastErrorAt).toISOString(),
      lastError: this.lastError,
      detail: this.detail(),
    };
  }

  private detail(): string | null {
    if (!this.options.enabled) return 'Disabled in configuration';
    const origin = this.deep?.result.origin ?? (os.platform() === 'win32' ? 'windows:cim' : 'posix');
    if (this.deepDegraded) return `Core telemetry live; deep probe (${origin}) degraded`;
    return `node:os + ${origin}`;
  }

  private status(freshness: FreshnessState): AdapterHealth['status'] {
    return deriveAdapterStatus({
      enabled: this.options.enabled,
      attempted: this.lastSuccessAt !== null || this.lastErrorAt !== null,
      freshness,
      partialFailure: this.deepDegraded,
    });
  }

  private freshness(now: number): FreshnessState {
    return computeFreshness({
      collectedAt: this.fast === null ? null : new Date(this.fast.at).toISOString(),
      now,
      staleAfterMs: this.options.staleAfterMs,
      disabled: !this.options.enabled,
      offline: this.fast === null && this.lastErrorAt !== null,
      fromCurrentSample: this.fast !== null && now - this.fast.at <= this.options.staleAfterMs / 2,
    });
  }

  private hostDescriptor(): HostDescriptor {
    const cpus = os.cpus();
    return {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpuCount: cpus.length > 0 ? cpus.length : null,
      cpuModel: cpus[0]?.model?.trim() ?? null,
    };
  }

  /** Provenance for values that come from the slow out-of-process probe. */
  private deepMeta(section: 'commit' | 'disk' | 'processes', now: number): SourceMetadataInput {
    const result = this.deep?.result ?? null;
    const hasValue = result !== null && result[section] !== null;
    return {
      adapterId: this.id,
      origin: result?.origin ?? 'unavailable',
      collectedAt: hasValue && this.deep ? new Date(this.deep.at).toISOString() : null,
      now,
      staleAfterMs: this.options.deepStaleAfterMs,
      disabled: !this.options.enabled,
      fromCurrentSample:
        hasValue && this.deep !== null && now - this.deep.at <= this.options.deepIntervalMs,
      note: hasValue ? null : (findNote(result, section) ?? 'not collected yet'),
    };
  }

  private appendDeepMetrics(metrics: SystemMetric[], now: number): void {
    const commit = this.deep?.result.commit ?? null;
    const commitMeta = this.deepMeta('commit', now);
    metrics.push({
      id: 'memory.commit',
      label: 'Commit charge',
      unit: 'bytes',
      value: commit?.usedBytes ?? null,
      total: commit?.limitBytes ?? null,
      percent: percentOf(commit?.usedBytes ?? null, commit?.limitBytes ?? null),
      available: commit !== null,
      source: buildSourceMetadata(commitMeta),
    });

    const disk = this.deep?.result.disk ?? null;
    const diskUsed = disk === null ? null : Math.max(0, disk.totalBytes - disk.freeBytes);
    const diskMeta = this.deepMeta('disk', now);
    metrics.push({
      id: 'disk.primary',
      label: disk === null ? 'Primary volume' : `Volume ${disk.mount}`,
      unit: 'bytes',
      value: diskUsed,
      total: disk?.totalBytes ?? null,
      percent: percentOf(diskUsed, disk?.totalBytes ?? null),
      available: disk !== null,
      source: buildSourceMetadata(diskMeta),
    });

    const processCount = this.deep?.result.processTotalCount ?? null;
    const processMeta = this.deepMeta('processes', now);
    metrics.push({
      id: 'process.count',
      label: 'Running processes',
      unit: 'count',
      value: processCount,
      total: null,
      percent: null,
      available: processCount !== null,
      source: buildSourceMetadata(processMeta),
    });
  }

  private appendGpuMetrics(metrics: SystemMetric[], now: number): void {
    const sample = this.gpuSample?.sample ?? null;
    const unavailableNote =
      this.gpu.unavailableReason ?? (sample === null ? 'not collected yet' : null);
    const base: SourceMetadataInput = {
      adapterId: this.id,
      origin: sample === null ? 'unavailable' : 'nvidia-smi',
      collectedAt:
        this.gpuSample === null ? null : new Date(this.gpuSample.at).toISOString(),
      now,
      staleAfterMs: this.options.deepStaleAfterMs,
      disabled: !this.options.enabled,
      fromCurrentSample:
        this.gpuSample !== null && now - this.gpuSample.at <= this.options.deepIntervalMs,
      note: sample === null ? unavailableNote : null,
    };

    metrics.push({
      id: 'gpu.utilization',
      label: sample?.name === undefined || sample?.name === null ? 'GPU load' : `${sample.name} load`,
      unit: 'percent',
      value: sample?.utilizationPercent ?? null,
      total: 100,
      percent: sample?.utilizationPercent ?? null,
      available: sample?.utilizationPercent != null,
      source: buildSourceMetadata(base),
    });

    metrics.push({
      id: 'gpu.memory',
      label: 'GPU memory',
      unit: 'bytes',
      value: sample?.memoryUsedBytes ?? null,
      total: sample?.memoryTotalBytes ?? null,
      percent: percentOf(sample?.memoryUsedBytes ?? null, sample?.memoryTotalBytes ?? null),
      available: sample?.memoryUsedBytes != null,
      source: buildSourceMetadata(base),
    });

    metrics.push({
      id: 'gpu.temperature',
      label: 'GPU temperature',
      unit: 'celsius',
      value: sample?.temperatureCelsius ?? null,
      total: null,
      percent: null,
      available: sample?.temperatureCelsius != null,
      source: buildSourceMetadata(base),
    });
  }

  private buildProcessSnapshot(now: number): ProcessSnapshot {
    const raw = this.deep?.result.processes ?? null;
    const totalMemory = this.fast?.memoryTotalBytes ?? null;
    const meta = this.deepMeta('processes', now);

    const top: ProcessSummary[] =
      raw === null
        ? []
        : raw.map((entry) => ({
            pid: entry.pid,
            name: redactProcessName(entry.name),
            memoryBytes: entry.memoryBytes,
            memoryPercent: percentOf(entry.memoryBytes, totalMemory),
            cpuSeconds: entry.cpuSeconds,
            isBraniac: entry.pid === process.pid,
          }));

    return {
      available: raw !== null,
      totalCount: this.deep?.result.processTotalCount ?? null,
      top,
      source: buildSourceMetadata(meta),
    };
  }
}

/** First probe note that explains why a section is missing. */
function findNote(result: DeepProbeResult | null, section: string): string | null {
  if (result === null) return null;
  return result.notes.find((note) => note.startsWith(section)) ?? result.notes[0] ?? null;
}
