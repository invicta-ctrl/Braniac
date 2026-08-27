import { buildSourceMetadata } from '../../shared/freshness.js';
import type {
  ProjectOrigin,
  ProjectState,
  RegistryAttribution,
  RegistryEntry,
} from '../../shared/types/core.js';
import { buildRepositoryRef } from '../adapters/astral/normalize.js';
import type { RegistrySource } from './source.js';

/**
 * Reconciles the projects a registry names with the projects a source can
 * actually read.
 *
 * The point of this layer is the asymmetry between the two lists. A project
 * source only reports what it can reach right now, so on its own it makes an
 * unreachable repository indistinguishable from one that does not exist. The
 * registry remembers that the project exists, and reconciliation keeps it on
 * screen — labelled unreachable — rather than letting it disappear.
 */
export class ProjectRegistry {
  private entries: RegistryEntry[] = [];
  private lastError: string | null = null;

  constructor(private readonly source: RegistrySource) {}

  get sourceId(): string {
    return this.source.id;
  }

  get attribution(): RegistryAttribution {
    return this.source.attribution();
  }

  /** Number of projects the registry currently names. */
  get size(): number {
    return this.entries.length;
  }

  /** Refresh the registry list. Never throws. */
  async refresh(): Promise<void> {
    try {
      this.entries = await this.source.list();
      this.lastError = null;
    } catch (error) {
      // A registry that cannot answer must not take the dashboard with it.
      this.lastError = error instanceof Error ? error.name : 'registry source failed';
      this.entries = [];
    }
  }

  get error(): string | null {
    return this.lastError;
  }

  entriesById(): Map<string, RegistryEntry> {
    return new Map(this.entries.map((entry) => [entry.projectId, entry]));
  }

  /**
   * Merge live projects with the registry.
   *
   * Discovered projects keep their live state and gain registry attribution
   * when the registry also names them. Registered projects with no live read
   * are synthesized as unreachable placeholders carrying no invented Git state.
   */
  reconcile(discovered: ProjectState[], now: number): ProjectState[] {
    const registered = this.entriesById();
    const seen = new Set<string>();
    const merged: ProjectState[] = [];

    for (const project of discovered) {
      const id = project.repository.projectId;
      seen.add(id);
      const entry = registered.get(id);
      const origin: ProjectOrigin = entry === undefined ? 'discovered' : 'both';

      merged.push({
        ...project,
        origin,
        // A project the source returned was read, even if that read degraded.
        reachable: project.status !== 'offline',
        registry: entry === undefined ? null : this.attribution,
        repository: {
          ...project.repository,
          // A registry label is the operator's own name for the project and
          // wins over the directory basename.
          name: entry?.label ?? project.repository.name,
        },
      });
    }

    for (const [id, entry] of registered) {
      if (seen.has(id)) continue;
      merged.push(this.placeholder(entry, now));
    }

    return merged;
  }

  /**
   * A registered project no source could read.
   *
   * Every live field is null rather than zero or empty-but-plausible: Braniac
   * knows the project exists and knows nothing else about it right now.
   */
  private placeholder(entry: RegistryEntry, now: number): ProjectState {
    const repository = buildRepositoryRef(entry.root, null);

    return {
      repository: { ...repository, name: entry.label ?? repository.name },
      git: {
        branch: null,
        detached: false,
        head: null,
        upstream: null,
        ahead: null,
        behind: null,
        dirty: null,
        changedFiles: null,
        additions: null,
        deletions: null,
        changedSample: [],
      },
      current: { spec: null, slice: null, step: null, nextAction: null, recoveryState: null },
      status: 'offline',
      origin: 'registered',
      reachable: false,
      registry: this.attribution,
      selected: false,
      note: 'Registered, but no project source can currently read it.',
      source: buildSourceMetadata({
        adapterId: 'registry',
        origin: `registry:${this.source.id}`,
        collectedAt: null,
        now,
        staleAfterMs: 0,
        offline: true,
        note: 'Never read by a project source.',
      }),
    };
  }
}
