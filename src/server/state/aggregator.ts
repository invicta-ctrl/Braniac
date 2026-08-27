import os from 'node:os';

import type { BraniacConfig } from '../../shared/schemas/config.js';
import type {
  AdapterHealth,
  AttentionItem,
  BraniacState,
  HealthResponse,
  HistorySample,
  ProjectState,
  RuntimeHealth,
  RuntimeStatus,
  SystemSnapshot,
} from '../../shared/types/core.js';
import { CONTRACT_VERSION } from '../../shared/types/core.js';
import type { BraniacEventEnvelope } from '../../shared/event-contract.js';
import { AstralAdapter } from '../adapters/astral/index.js';
import { pendingAdapterHealth } from '../adapters/registry.js';
import { ConfigRegistrySource } from '../registry/config-source.js';
import { ProjectRegistry } from '../registry/registry.js';
import { SystemAdapter } from '../adapters/system/index.js';
import { ActivityLog } from '../events/activity-log.js';
import { AttentionTracker, evaluateAttention } from './attention.js';
import { RingBuffer } from './history.js';
import { ProjectTransitionTracker } from './project-events.js';

/**
 * The single sampling loop and the only place normalized Braniac state is built.
 *
 * There is exactly one aggregator per runtime and exactly two timers, no matter
 * how many browsers are attached: the browser never triggers a sample, it only
 * receives what this loop already produced.
 */

export interface AggregatorOptions {
  config: BraniacConfig;
  version: string;
  /** Injected so tests can substitute a deterministic adapter. */
  systemAdapter?: SystemAdapter;
  /** Injected so tests can substitute a deterministic project source. */
  astralAdapter?: AstralAdapter;
  /** Injected so tests can substitute a deterministic registry. */
  projectRegistry?: ProjectRegistry;
  /** Reports the number of attached SSE clients for runtime health. */
  streamClientCount?: () => number;
  now?: () => number;
}

export type StateListener = (state: BraniacState) => void;
export type ActivityListener = (event: BraniacEventEnvelope) => void;

export class StateAggregator {
  private readonly config: BraniacConfig;
  private readonly version: string;
  private readonly now: () => number;
  private readonly streamClientCount: () => number;

  private readonly system: SystemAdapter;
  private readonly astral: AstralAdapter;
  private readonly registry: ProjectRegistry;
  private readonly history: RingBuffer<HistorySample>;
  private readonly activity: ActivityLog;
  private readonly attention = new AttentionTracker();
  private readonly projectTransitions = new ProjectTransitionTracker();

  private readonly stateListeners = new Set<StateListener>();
  private readonly activityListeners = new Set<ActivityListener>();

  private fastTimer: ReturnType<typeof setInterval> | null = null;
  private slowTimer: ReturnType<typeof setInterval> | null = null;
  private astralTimer: ReturnType<typeof setInterval> | null = null;
  private deepInFlight = false;
  private running = false;
  private projects: ProjectState[] = [];

  private startedAt: number;
  private sampleCount = 0;
  private currentAttention: AttentionItem[] = [];
  private lastAdapterStatus = new Map<string, AdapterHealth['status']>();

  constructor(options: AggregatorOptions) {
    this.config = options.config;
    this.version = options.version;
    this.now = options.now ?? Date.now;
    this.streamClientCount = options.streamClientCount ?? (() => 0);
    this.startedAt = this.now();

    this.history = new RingBuffer<HistorySample>(this.config.sampling.historySamples);
    this.activity = new ActivityLog(this.config.sampling.activityLimit);
    this.system =
      options.systemAdapter ??
      new SystemAdapter({
        enabled: this.config.adapters.system,
        topProcessCount: this.config.sampling.topProcessCount,
        staleAfterMs: this.config.thresholds.staleAfterMs,
        // The deep probe runs far less often, so it gets its own wider window.
        deepStaleAfterMs: Math.max(
          this.config.thresholds.staleAfterMs,
          this.config.sampling.slowIntervalMs * 2,
        ),
        deepIntervalMs: this.config.sampling.slowIntervalMs,
        primaryPath: process.cwd(),
      });

    this.astral =
      options.astralAdapter ??
      new AstralAdapter({
        enabled: this.config.adapters.astral,
        config: this.config.astral,
        // Read at construction and held in memory only; never persisted,
        // logged, or included in any API payload.
        token: process.env[this.config.astral.tokenEnvVar] ?? null,
      });

    this.registry =
      options.projectRegistry ??
      new ProjectRegistry(new ConfigRegistrySource(this.config.projects));
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onActivity(listener: ActivityListener): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

  /** Take the first samples and arm both timers. Idempotent. */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.startedAt = this.now();

    this.record({
      type: 'runtime.started',
      category: 'runtime',
      severity: 'info',
      source: { adapterId: 'runtime', origin: 'state-aggregator' },
      target: { kind: 'runtime', id: 'braniac' },
      payload: {
        title: 'Braniac started',
        detail: `${os.platform()} ${os.release()} · sampling every ${this.config.sampling.fastIntervalMs}ms`,
      },
    });

    this.tickFast();
    await this.tickSlow();
    // The registry is local and cheap, so it is loaded before the first frame:
    // registered projects should be listed from the start, even if no project
    // source can reach any of them.
    await this.registry.refresh();
    // The first Astral sweep is deliberately not awaited: Astral may be absent
    // or slow, and startup must not wait on an optional adapter.
    void this.tickProjects();

    this.fastTimer = setInterval(() => this.tickFast(), this.config.sampling.fastIntervalMs);
    this.slowTimer = setInterval(() => {
      void this.tickSlow();
    }, this.config.sampling.slowIntervalMs);
    // No timer when there is nothing to refresh — neither a project source nor
    // a registered project — rather than one that wakes only to return.
    if (this.config.adapters.astral || this.registry.size > 0) {
      this.astralTimer = setInterval(() => {
        void this.tickProjects();
      }, this.config.astral.refreshIntervalMs);
      this.astralTimer.unref?.();
    }
    this.fastTimer.unref?.();
    this.slowTimer.unref?.();
  }

  /** Release every timer. Safe to call when not running. */
  stop(): void {
    this.running = false;
    if (this.fastTimer !== null) clearInterval(this.fastTimer);
    if (this.slowTimer !== null) clearInterval(this.slowTimer);
    if (this.astralTimer !== null) clearInterval(this.astralTimer);
    this.fastTimer = null;
    this.slowTimer = null;
    this.astralTimer = null;
    this.stateListeners.clear();
    this.activityListeners.clear();
  }

  /** Number of live sampling timers. Used by leak tests. */
  get timerCount(): number {
    return (
      (this.fastTimer === null ? 0 : 1) +
      (this.slowTimer === null ? 0 : 1) +
      (this.astralTimer === null ? 0 : 1)
    );
  }

  private tickFast(): void {
    const now = this.now();
    this.system.sampleFast(now);
    this.sampleCount += 1;

    const snapshot = this.system.buildSnapshot(now);
    this.history.push(toHistorySample(snapshot, now));
    this.refreshAttention(snapshot, now);
    this.emitState();
  }

  private async tickSlow(): Promise<void> {
    // A slow probe that outlives its interval must not stack up.
    if (this.deepInFlight) return;
    this.deepInFlight = true;
    try {
      await this.system.sampleDeep(this.now());
    } finally {
      this.deepInFlight = false;
    }
    const now = this.now();
    this.refreshAttention(this.system.buildSnapshot(now), now);
    this.emitState();
  }

  /**
   * Astral sweep on its own cadence.
   *
   * The adapter suppresses overlapping sweeps internally, and this runs on a
   * separate timer from machine telemetry, so however long Astral takes the
   * 2-second CPU/RAM loop keeps its cadence.
   */
  private async tickProjects(): Promise<void> {
    await this.registry.refresh();
    if (this.config.adapters.astral) {
      await this.astral.refresh();
    }

    const now = this.now();
    this.projects = this.buildProjectList(now);

    for (const transition of this.projectTransitions.reconcile(this.projects)) {
      this.record({
        type: transition.kind,
        category: 'project',
        severity: transition.severity,
        source: { adapterId: 'projects', origin: 'project-transition-tracker' },
        target: {
          kind: 'project',
          id: transition.source,
          projectId: transition.source,
        },
        payload: { title: transition.title, detail: transition.detail },
        dedupeKey: `${transition.kind}:${transition.detail ?? transition.title}`,
        dedupeGroup: projectDedupeGroup(transition.kind, transition.source),
        at: now,
      });
    }

    this.refreshAttention(this.system.buildSnapshot(now), now);
    this.emitState();
  }

  private refreshAttention(snapshot: SystemSnapshot | null, now: number): void {
    const adapters = this.adapterHealth(now);
    this.trackAdapterTransitions(adapters, now);

    const raised = evaluateAttention({
      now,
      thresholds: this.config.thresholds,
      system: snapshot,
      projects: this.projects,
      history: this.history.toArray(),
      adapters,
      activeSeverities: this.attention.activeSeverities,
    });

    const { items, opened, closed } = this.attention.reconcile(raised, now);
    this.currentAttention = items;

    for (const item of opened) {
      this.record({
        type: 'attention.raised',
        category: 'attention',
        severity: item.severity,
        source: { adapterId: item.source, origin: 'attention-tracker' },
        target: attentionTarget(item),
        payload: { title: item.title, detail: item.detail, attentionId: item.id },
        dedupeKey: `raised:${item.id}`,
        dedupeGroup: `attention:${item.id}`,
        at: now,
      });
    }
    for (const item of closed) {
      this.record({
        type: 'attention.cleared',
        category: 'attention',
        severity: 'info',
        source: { adapterId: item.source, origin: 'attention-tracker' },
        target: attentionTarget(item),
        payload: {
          title: `${item.title} cleared`,
          detail: 'The condition is no longer met.',
          attentionId: item.id,
        },
        dedupeKey: `cleared:${item.id}`,
        dedupeGroup: `attention:${item.id}`,
        at: now,
      });
    }
  }

  /** Emit activity only when an adapter's status actually changes. */
  private trackAdapterTransitions(adapters: AdapterHealth[], now: number): void {
    for (const adapter of adapters) {
      const previous = this.lastAdapterStatus.get(adapter.id);
      if (previous === adapter.status) continue;
      this.lastAdapterStatus.set(adapter.id, adapter.status);
      if (previous === undefined) continue; // first observation is not a transition

      this.record({
        type: 'adapter.status_changed',
        category: 'adapter',
        severity: adapter.status === 'healthy' ? 'info' : adapter.required ? 'critical' : 'warning',
        source: { adapterId: adapter.id, origin: 'state-aggregator' },
        target: { kind: 'adapter', id: adapter.id },
        payload: {
          title: `${adapter.label} ${adapter.status}`,
          detail: adapter.lastError ?? adapter.detail,
          previousStatus: previous,
          status: adapter.status,
        },
        dedupeKey: `status:${adapter.status}`,
        dedupeGroup: `adapter.status:${adapter.id}`,
        at: now,
      });
    }
  }

  /** Record an activity event and notify listeners. */
  record(input: Parameters<ActivityLog['record']>[0]): BraniacEventEnvelope | null {
    const event = this.activity.record(input);
    if (event === null) return null;
    for (const listener of this.activityListeners) listener(event);
    return event;
  }

  private emitState(): void {
    if (this.stateListeners.size === 0) return;
    const state = this.getState();
    for (const listener of this.stateListeners) listener(state);
  }

  private adapterHealth(now: number): AdapterHealth[] {
    return [
      this.system.health(now),
      this.astral.health(now),
      ...pendingAdapterHealth(this.config.adapters),
    ];
  }

  getState(): BraniacState {
    const now = this.now();
    const snapshot = this.system.buildSnapshot(now);
    const runtime = this.runtimeHealth(now);
    return {
      contractVersion: runtime.contractVersion,
      generatedAt: new Date(now).toISOString(),
      runtime,
      system: snapshot,
      // Rebuilt on read so freshness ages between sweeps rather than looking
      // live until the next one lands.
      projects: this.buildProjectList(now),
      history: this.history.toArray(),
      adapters: this.adapterHealth(now),
      attention: this.currentAttention,
      activity: this.activity.listLegacy(),
      events: this.activity.list(),
    };
  }

  /** Normalized projects for the API, without rebuilding the whole envelope. */
  getProjects(): ProjectState[] {
    return this.buildProjectList(this.now());
  }

  /**
   * Live projects reconciled against the registry.
   *
   * Reconciliation happens above the adapter so the adapter stays "what a
   * project source can read" and the registry stays "what we know exists".
   * Swapping the registry source later changes neither.
   */
  private buildProjectList(now: number): ProjectState[] {
    const discovered = this.config.adapters.astral ? this.astral.buildProjects(now) : [];
    return this.registry.reconcile(discovered, now);
  }

  getHealth(): HealthResponse {
    const now = this.now();
    const runtime = this.runtimeHealth(now);
    return {
      status: runtime.status,
      version: this.version,
      contractVersion: runtime.contractVersion,
      uptimeSeconds: runtime.uptimeSeconds,
      pid: process.pid,
      startedAt: runtime.startedAt,
      generatedAt: new Date(now).toISOString(),
      adapters: this.adapterHealth(now).map((adapter) => ({
        id: adapter.id,
        status: adapter.status,
      })),
      attentionCount: this.currentAttention.length,
      streamClients: this.streamClientCount(),
    };
  }

  getSystemSnapshot(): SystemSnapshot | null {
    return this.system.buildSnapshot(this.now());
  }

  private runtimeHealth(now: number): RuntimeHealth {
    const memory = process.memoryUsage();
    return {
      status: this.runtimeStatus(now),
      version: this.version,
      contractVersion: CONTRACT_VERSION,
      pid: process.pid,
      startedAt: new Date(this.startedAt).toISOString(),
      uptimeSeconds: Math.max(0, Math.round((now - this.startedAt) / 1000)),
      host: this.config.host,
      port: this.config.port,
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      fastSamplingIntervalMs: this.config.sampling.fastIntervalMs,
      slowSamplingIntervalMs: this.config.sampling.slowIntervalMs,
      streamClients: this.streamClientCount(),
      sampleCount: this.sampleCount,
    };
  }

  private runtimeStatus(now: number): RuntimeStatus {
    if (this.sampleCount === 0) return 'starting';
    const required = this.adapterHealth(now).filter((adapter) => adapter.required);
    if (required.some((adapter) => adapter.status === 'offline')) return 'degraded';
    if (required.some((adapter) => adapter.status === 'degraded')) return 'degraded';
    return 'healthy';
  }
}

function attentionTarget(item: Pick<AttentionItem, 'id' | 'source'>): {
  kind: 'machine' | 'adapter' | 'project';
  id: string;
  projectId?: string;
} {
  const projectMatch = /^project\.(.+)\.(?:offline|blocked|stale)$/.exec(item.id);
  if (projectMatch?.[1] !== undefined) {
    return { kind: 'project', id: projectMatch[1], projectId: projectMatch[1] };
  }
  if (item.id.startsWith('adapter.')) return { kind: 'adapter', id: item.source };
  return { kind: 'machine', id: 'local' };
}

function projectDedupeGroup(type: string, projectId: string): string {
  const transition = type.replace(/^project\./, '');
  const dimension =
    transition === 'connected' || transition === 'disconnected'
      ? 'presence'
      : transition === 'degraded' || transition === 'recovered'
        ? 'status'
        : transition.replace(/_changed$/, '');
  return `project.${dimension}:${projectId}`;
}

function toHistorySample(snapshot: SystemSnapshot | null, now: number): HistorySample {
  const pick = (id: string) => snapshot?.metrics.find((metric) => metric.id === id) ?? null;
  return {
    at: new Date(now).toISOString(),
    cpuPercent: pick('cpu.usage')?.percent ?? null,
    memoryPercent: pick('memory.physical')?.percent ?? null,
    commitPercent: pick('memory.commit')?.percent ?? null,
  };
}
