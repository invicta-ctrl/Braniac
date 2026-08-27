import { buildSourceMetadata, computeFreshness } from '../../../shared/freshness.js';
import type { AstralConfig } from '../../../shared/schemas/config.js';
import type {
  AdapterHealth,
  FreshnessState,
  ProjectState,
} from '../../../shared/types/core.js';
import { redactErrorMessage } from '../system/redact.js';
import { AstralClient, AstralRequestError, type AstralHealthz } from './client.js';
import {
  buildGitState,
  buildProjectCurrent,
  buildRepositoryRef,
  deriveProjectStatus,
  projectIdForRoot,
  type AstralChangesPayload,
  type AstralResumePayload,
  type AstralWorkspacePayload,
} from './normalize.js';

/**
 * The Astral Bridge adapter: Braniac's read-only view of the real development
 * environment.
 *
 * Astral remains the deterministic repository authority. This adapter consumes
 * its supported MCP surface and never shells out to Git, never writes, and
 * never touches the Astral source tree.
 *
 * Refresh discipline:
 *
 * - one sweep at a time, guarded by an in-flight flag, so a slow Astral cannot
 *   stack refreshes;
 * - the sweep is asynchronous and owned by the aggregator's own timer, so it
 *   can never delay the 2-second machine telemetry loop;
 * - one failing repository degrades only that repository;
 * - a total outage keeps the last known projects and marks them stale rather
 *   than making them disappear, which would read as "no repositories".
 */

export const ASTRAL_ADAPTER_ID = 'astral';

export interface AstralAdapterOptions {
  enabled: boolean;
  config: AstralConfig;
  /** Resolved from the environment; never persisted or logged. */
  token?: string | null;
  /** Injected for tests. */
  client?: AstralClient;
  now?: () => number;
}

interface ProjectRecord {
  root: string;
  collectedAt: number;
  reachable: boolean;
  workspaceId: string | null;
  status: string | null;
  resume: AstralResumePayload | null;
  changes: AstralChangesPayload | null;
  note: string | null;
}

export class AstralAdapter {
  readonly id = ASTRAL_ADAPTER_ID;
  readonly label = 'Astral Bridge';
  /**
   * Optional for runtime health on purpose: Braniac must stay `healthy` and
   * fully usable for machine telemetry when Astral is not running.
   */
  readonly required = false;

  private readonly options: AstralAdapterOptions;
  private readonly client: AstralClient;
  private readonly now: () => number;

  private projects = new Map<string, ProjectRecord>();
  private refreshing = false;
  private lastAttemptAt: number | null = null;
  private lastSuccessAt: number | null = null;
  private lastErrorAt: number | null = null;
  private lastError: string | null = null;
  private lastErrorKind: AstralRequestError['kind'] | null = null;
  private astralVersion: string | null = null;
  private toolMode: string | null = null;
  private defaultRoot: string | null = null;
  private reachable = false;
  private refreshCount = 0;

  constructor(options: AstralAdapterOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.client =
      options.client ??
      new AstralClient({
        endpoint: options.config.endpoint,
        requestTimeoutMs: options.config.requestTimeoutMs,
        token: options.token ?? null,
      });
  }

  get enabled(): boolean {
    return this.options.enabled;
  }

  /** Completed sweeps. Used by tests to prove overlap suppression. */
  get sweepCount(): number {
    return this.refreshCount;
  }

  get isRefreshing(): boolean {
    return this.refreshing;
  }

  /**
   * One bounded sweep: health, workspace discovery, then per-repository state.
   * Never throws — every failure is recorded as adapter or project state.
   */
  async refresh(): Promise<void> {
    if (!this.options.enabled || this.refreshing) return;
    this.refreshing = true;
    this.lastAttemptAt = this.now();

    try {
      const health = await this.client.healthz();
      const roots = this.selectRoots(health);
      this.toolMode = health.toolMode ?? null;
      this.defaultRoot = health.defaultRoot ?? null;

      await this.refreshProjects(roots);

      this.astralVersion = this.client.identity?.version ?? this.astralVersion;
      this.reachable = true;
      this.lastSuccessAt = this.now();
      this.lastError = null;
      this.lastErrorKind = null;
    } catch (error) {
      // Total outage: keep the last known projects, but stop calling them live.
      this.reachable = false;
      this.lastErrorAt = this.now();
      this.lastError =
        error instanceof AstralRequestError ? error.message : redactErrorMessage(error);
      this.lastErrorKind = error instanceof AstralRequestError ? error.kind : null;
      this.client.reset();
    } finally {
      this.refreshCount += 1;
      this.refreshing = false;
    }
  }

  /** Allowed roots, bounded so a large registry cannot flood the envelope. */
  private selectRoots(health: AstralHealthz): string[] {
    const roots = health.allowedRoots ?? [];
    const unique = [...new Set(roots.filter((root) => root.trim() !== ''))];
    return unique.slice(0, this.options.config.maxProjects);
  }

  private async refreshProjects(roots: string[]): Promise<void> {
    const seen = new Set<string>();

    for (const root of roots) {
      const projectId = projectIdForRoot(root);
      seen.add(projectId);
      // Sequential on purpose: Astral is a single local process, and a
      // parallel fan-out would just queue inside it while costing more memory.
      this.projects.set(projectId, await this.readProject(root));
    }

    // A root removed from Astral's registry stops being reported.
    for (const projectId of [...this.projects.keys()]) {
      if (!seen.has(projectId)) this.projects.delete(projectId);
    }
  }

  /** Read one repository. A failure here degrades only this repository. */
  private async readProject(root: string): Promise<ProjectRecord> {
    const previous = this.projects.get(projectIdForRoot(root)) ?? null;

    try {
      const workspace = await this.client.callTool<AstralWorkspacePayload>('open_workspace', {
        root,
        include_tree: false,
        include_skills: false,
        bootstrap_context: false,
      });

      const workspaceId =
        typeof workspace.workspace_id === 'string' ? workspace.workspace_id : null;
      const status = typeof workspace.git_status === 'string' ? workspace.git_status : null;

      const [resume, changes] = await Promise.all([
        this.tryTool<AstralResumePayload>('astral_resume', { workspace_id: workspaceId }),
        this.tryTool<AstralChangesPayload>('show_changes', {
          workspace_id: workspaceId,
          include_diff: false,
        }),
      ]);

      return {
        root,
        collectedAt: this.now(),
        reachable: true,
        workspaceId,
        status,
        resume,
        changes,
        note: null,
      };
    } catch (error) {
      const note =
        error instanceof AstralRequestError ? error.message : redactErrorMessage(error);
      // Preserve the last good reading so the row degrades instead of vanishing.
      return previous !== null
        ? { ...previous, reachable: false, note }
        : {
            root,
            collectedAt: this.now(),
            reachable: false,
            workspaceId: null,
            status: null,
            resume: null,
            changes: null,
            note,
          };
    }
  }

  /** Optional tool: absence degrades a field, it does not fail the project. */
  private async tryTool<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
    try {
      return await this.client.callTool<T>(name, args);
    } catch {
      return null;
    }
  }

  /** Normalized projects, newest state first by operational relevance. */
  buildProjects(now: number): ProjectState[] {
    if (!this.options.enabled) return [];

    const projects = [...this.projects.values()].map((record) => {
      const collectedAt = new Date(record.collectedAt).toISOString();
      const age = now - record.collectedAt;
      const stale = age > this.options.config.staleAfterMs;
      const reachable = record.reachable && this.reachable;

      const git = buildGitState({
        status: record.status,
        resume: record.resume,
        changes: record.changes,
        sampleSize: this.options.config.changedSampleSize,
      });
      const current = buildProjectCurrent(record.resume);

      return {
        repository: buildRepositoryRef(record.root, record.workspaceId),
        git,
        current,
        status: deriveProjectStatus({ reachable, stale, git, current }),
        // Everything this adapter returns was discovered by reading it. The
        // registry layer above re-labels anything it also knows about.
        origin: 'discovered',
        reachable,
        registry: null,
        selected: this.defaultRoot !== null && sameRoot(record.root, this.defaultRoot),
        note: record.note ?? (reachable ? null : this.lastError),
        source: buildSourceMetadata({
          adapterId: this.id,
          origin: 'astral:mcp',
          collectedAt,
          now,
          staleAfterMs: this.options.config.staleAfterMs,
          disabled: !this.options.enabled,
          offline: !reachable,
          fromCurrentSample: age <= this.options.config.refreshIntervalMs,
          note: record.note,
        }),
      } satisfies ProjectState;
    });

    return projects.sort(byOperationalRelevance);
  }

  health(now: number): AdapterHealth {
    const freshness = this.freshness(now);
    return {
      id: this.id,
      label: this.label,
      status: this.status(freshness),
      freshness,
      required: this.required,
      lastSuccessAt:
        this.lastSuccessAt === null ? null : new Date(this.lastSuccessAt).toISOString(),
      lastErrorAt: this.lastErrorAt === null ? null : new Date(this.lastErrorAt).toISOString(),
      lastError: this.lastError,
      detail: this.detail(),
    };
  }

  private detail(): string | null {
    if (!this.options.enabled) return 'Disabled in configuration';
    if (this.lastAttemptAt === null) {
      // Between startup and the first completed sweep nothing is known yet.
      // Claiming the runtime is absent here would assert something untested.
      return `Contacting ${this.options.config.endpoint}…`;
    }
    if (!this.reachable) {
      // An Astral that answers but rejects the request is a different problem
      // from one that is not running, and needs a different fix.
      return this.lastErrorKind === 'auth'
        ? `Astral at ${this.options.config.endpoint} requires a token; set ${this.options.config.tokenEnvVar}`
        : `No Astral runtime at ${this.options.config.endpoint}`;
    }
    const version = this.astralVersion === null ? '' : ` ${this.astralVersion}`;
    const mode = this.toolMode === null ? '' : ` · tools=${this.toolMode}`;
    const count = this.projects.size;
    return `Astral Bridge${version} · ${count} workspace${count === 1 ? '' : 's'}${mode}`;
  }

  private status(freshness: FreshnessState): AdapterHealth['status'] {
    if (!this.options.enabled) return 'disabled';
    if (freshness === 'unknown') return this.lastAttemptAt === null ? 'unconfigured' : 'offline';
    if (freshness === 'offline') return 'offline';
    if (freshness === 'stale') return 'degraded';
    // Reachable, but some repository failed its own read.
    return [...this.projects.values()].some((project) => !project.reachable)
      ? 'degraded'
      : 'healthy';
  }

  private freshness(now: number): FreshnessState {
    return computeFreshness({
      collectedAt:
        this.lastSuccessAt === null ? null : new Date(this.lastSuccessAt).toISOString(),
      now,
      staleAfterMs: this.options.config.staleAfterMs,
      disabled: !this.options.enabled,
      offline: !this.reachable && this.lastAttemptAt !== null,
      fromCurrentSample:
        this.lastSuccessAt !== null &&
        now - this.lastSuccessAt <= this.options.config.refreshIntervalMs,
    });
  }

  /** Astral runtime version, when a handshake has succeeded. */
  get version(): string | null {
    return this.astralVersion;
  }
}

/** Path comparison tolerant of separator and case differences on Windows. */
function sameRoot(a: string, b: string): boolean {
  const normalize = (value: string) =>
    value.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  return normalize(a) === normalize(b);
}

/** Problems first, then active work, then a stable name order. */
function byOperationalRelevance(a: ProjectState, b: ProjectState): number {
  const rank: Record<ProjectState['status'], number> = {
    offline: 0,
    blocked: 1,
    unknown: 2,
    active: 3,
    idle: 4,
  };
  if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
  return a.repository.name.localeCompare(b.repository.name);
}
