import type { ThresholdConfig } from '../../shared/schemas/config.js';
import type {
  AdapterHealth,
  AttentionItem,
  AttentionSeverity,
  HistorySample,
  ProjectState,
  SystemSnapshot,
} from '../../shared/types/core.js';

/**
 * The single place operational thresholds are evaluated.
 *
 * No component, route, or adapter may decide on its own what counts as
 * "too much RAM" — every rule lives here and reads from `ThresholdConfig`, so
 * thresholds stay configurable rather than scattered as magic numbers.
 */

export interface AttentionInput {
  now: number;
  thresholds: ThresholdConfig;
  system: SystemSnapshot | null;
  /** Repositories reported by a project source, empty when none is configured. */
  projects?: ProjectState[];
  history: HistorySample[];
  adapters: AdapterHealth[];
  /**
   * Severity each item was raised at on the previous tick. Rules relax the
   * boundary an item would fall back across, so a value hovering on a
   * threshold neither clears nor changes severity every tick.
   */
  activeSeverities?: ReadonlyMap<string, AttentionSeverity>;
}

/** Raised item without the `since` timestamp, which the tracker owns. */
type RaisedItem = Omit<AttentionItem, 'since'>;

export function evaluateAttention(input: AttentionInput): RaisedItem[] {
  const items: RaisedItem[] = [];
  const { thresholds } = input;
  const active = input.activeSeverities ?? new Map<string, AttentionSeverity>();

  const metric = (id: string) => input.system?.metrics.find((entry) => entry.id === id) ?? null;

  /**
   * Thresholds for one item, relaxed only on the boundaries it could fall back
   * across. An item raised as a warning still needs the full critical
   * threshold to escalate; relaxing that too would make a value sitting just
   * under it oscillate between severities on every sample.
   */
  const bandFor = (id: string, warnAt: number, criticalAt: number) => {
    const current = active.get(id);
    const relax = thresholds.hysteresisPercent;
    return {
      warnAt: current === undefined ? warnAt : warnAt - relax,
      criticalAt: current === 'critical' ? criticalAt - relax : criticalAt,
    };
  };

  const memory = metric('memory.physical');
  if (memory?.available && memory.percent !== null) {
    const band = bandFor(
      'memory.physical.pressure',
      thresholds.memoryWarnPercent,
      thresholds.memoryCriticalPercent,
    );
    const severity = severityFor(memory.percent, band.warnAt, band.criticalAt);
    if (severity !== null) {
      items.push({
        id: 'memory.physical.pressure',
        severity,
        title: severity === 'critical' ? 'Physical memory critical' : 'Physical memory pressure',
        detail: pressureDetail(
          'Physical RAM',
          memory.percent,
          severity === 'critical' ? thresholds.memoryCriticalPercent : thresholds.memoryWarnPercent,
          thresholds.hysteresisPercent,
        ),
        source: 'system',
        metricId: memory.id,
      });
    }
  }

  const commit = metric('memory.commit');
  if (commit?.available && commit.percent !== null) {
    const band = bandFor(
      'memory.commit.pressure',
      thresholds.commitWarnPercent,
      thresholds.commitCriticalPercent,
    );
    const severity = severityFor(commit.percent, band.warnAt, band.criticalAt);
    if (severity !== null) {
      items.push({
        id: 'memory.commit.pressure',
        severity,
        title: severity === 'critical' ? 'Commit charge critical' : 'Commit charge pressure',
        detail: pressureDetail(
          'Commit charge',
          commit.percent,
          severity === 'critical' ? thresholds.commitCriticalPercent : thresholds.commitWarnPercent,
          thresholds.hysteresisPercent,
        ),
        source: 'system',
        metricId: commit.id,
      });
    }
  }

  const disk = metric('disk.primary');
  const diskBand = bandFor('disk.primary.pressure', thresholds.diskWarnPercent, 101);
  if (disk?.available && disk.percent !== null && disk.percent >= diskBand.warnAt) {
    items.push({
      id: 'disk.primary.pressure',
      severity: 'warning',
      title: 'Primary volume nearly full',
      detail: pressureDetail(
        disk.label,
        disk.percent,
        thresholds.diskWarnPercent,
        thresholds.hysteresisPercent,
      ),
      source: 'system',
      metricId: disk.id,
    });
  }

  // CPU is evaluated over a window: a single busy sample is normal, a sustained
  // run of them is worth surfacing.
  if (isCpuSustained(input.history, thresholds, active.has('cpu.usage.sustained'))) {
    const latest = input.history[input.history.length - 1]?.cpuPercent ?? null;
    items.push({
      id: 'cpu.usage.sustained',
      severity: 'warning',
      title: 'Sustained CPU load',
      detail: `CPU has stayed at or above ${thresholds.cpuWarnPercent}% for ${thresholds.cpuSustainedSamples} consecutive samples${
        latest === null ? '' : ` (currently ${latest.toFixed(1)}%)`
      }.`,
      source: 'system',
      metricId: 'cpu.usage',
    });
  }

  for (const adapter of input.adapters) {
    if (adapter.status === 'offline') {
      // An enabled-but-optional adapter going offline is worth surfacing, but
      // it must not read as critical: Braniac stays fully usable without it.
      items.push({
        id: `adapter.${adapter.id}.offline`,
        severity: adapter.required ? 'critical' : 'warning',
        /*
         * "adapter" is load-bearing. An adapter and a repository can share a
         * name — the Astral Bridge adapter reads a repository also called
         * Astral Bridge — and without the distinction two different failures
         * read as the same sentence.
         */
        title: `${adapter.label} adapter offline`,
        detail: adapter.lastError ?? 'The adapter is enabled but is not reporting any data.',
        source: adapter.id,
        metricId: null,
      });
    } else if (adapter.status === 'degraded') {
      items.push({
        id: `adapter.${adapter.id}.degraded`,
        severity: 'warning',
        title: `${adapter.label} degraded`,
        detail: adapter.lastError ?? adapter.detail ?? 'The adapter is only partially reporting.',
        source: adapter.id,
        metricId: null,
      });
    }
  }

  /*
   * Project rules are deliberately narrow. A dirty worktree is normal working
   * state, not an incident, so it is surfaced on Projects and in Activity but
   * never raised here — otherwise every active repository would sit permanently
   * in the attention list and the list would stop meaning anything.
   */
  for (const project of input.projects ?? []) {
    const name = project.repository.name;
    if (project.status === 'offline') {
      items.push({
        id: `project.${project.repository.projectId}.offline`,
        severity: 'warning',
        // "repository" prevents this reading as though the Braniac runtime
        // itself were disconnected, which is what the operator saw.
        title: `${name} repository unreachable`,
        detail: project.note ?? 'The project source can no longer read this repository.',
        source: project.source.adapterId,
        metricId: null,
      });
    } else if (project.status === 'blocked') {
      items.push({
        id: `project.${project.repository.projectId}.blocked`,
        severity: 'warning',
        title: `${name} repository blocked`,
        detail: project.current.step ?? 'The project source reports a blocked state.',
        source: project.source.adapterId,
        metricId: null,
      });
    } else if (project.source.freshness === 'stale') {
      items.push({
        id: `project.${project.repository.projectId}.stale`,
        severity: 'warning',
        title: `${name} repository state is stale`,
        detail: 'No fresh read from the project source; values shown are last known.',
        source: project.source.adapterId,
        metricId: null,
      });
    }
  }

  if (input.system !== null && input.system.freshness === 'stale') {
    items.push({
      id: 'telemetry.stale',
      severity: 'warning',
      title: 'Telemetry stale',
      detail: `No fresh sample within ${Math.round(thresholds.staleAfterMs / 1000)}s. Displayed values are last known, not live.`,
      source: 'system',
      metricId: null,
    });
  }

  return items;
}

/**
 * Detail line for a threshold item.
 *
 * The release point is stated explicitly: while hysteresis holds an item open,
 * the current value can sit below the raise threshold, and reporting only the
 * raise threshold would read as a contradiction.
 */
function pressureDetail(
  subject: string,
  percent: number,
  raiseAt: number,
  hysteresis: number,
): string {
  const clearsBelow = Math.max(0, raiseAt - hysteresis);
  const band =
    hysteresis > 0 ? `raised at ${raiseAt}%, clears below ${clearsBelow}%` : `threshold ${raiseAt}%`;
  return `${subject} is ${percent.toFixed(1)}% used (${band}).`;
}

function severityFor(
  percent: number,
  warnAt: number,
  criticalAt: number,
): AttentionSeverity | null {
  if (percent >= criticalAt) return 'critical';
  if (percent >= warnAt) return 'warning';
  return null;
}

/**
 * Whether sustained CPU load should be reported for the current window.
 *
 * Raising and releasing are deliberately asymmetric. Raising needs the whole
 * window at or above the threshold, so a brief spike is ignored. Releasing
 * needs the whole window back *below* the release threshold — clearing on a
 * single dip is what made a machine oscillating around the threshold raise and
 * clear the same item every few seconds, filling the activity log with the same
 * two lines.
 */
export function isCpuSustained(
  history: HistorySample[],
  thresholds: ThresholdConfig,
  currentlyActive = false,
): boolean {
  const window = history.slice(-thresholds.cpuSustainedSamples);
  // Not enough history to judge either way: hold whatever state we are in.
  if (window.length < thresholds.cpuSustainedSamples) return currentlyActive;

  const values = window.map((sample) => sample.cpuPercent);
  if (values.some((value) => value === null)) {
    // An unreadable sample is not evidence of load, but it is not evidence of
    // recovery either, so it can never raise the item and never clears it.
    return currentlyActive;
  }

  if (!currentlyActive) {
    return values.every((value) => (value as number) >= thresholds.cpuWarnPercent);
  }

  const releaseAt = thresholds.cpuWarnPercent - thresholds.hysteresisPercent;
  return !values.every((value) => (value as number) < releaseAt);
}

/**
 * Tracks raise/clear transitions so attention items keep a stable `since`
 * timestamp and so activity events fire once per episode instead of once per
 * sampling tick.
 */
export interface ClosedAttention {
  id: string;
  title: string;
  /** Carried through so a cleared event is attributed like the raised one. */
  source: string;
}

export class AttentionTracker {
  private active = new Map<
    string,
    { since: number; severity: AttentionSeverity; title: string; source: string }
  >();

  /**
   * Reconcile the currently raised items against the previous tick.
   * Returns the enriched items plus the transitions that just happened.
   */
  reconcile(
    raised: RaisedItem[],
    now: number,
  ): { items: AttentionItem[]; opened: AttentionItem[]; closed: ClosedAttention[] } {
    const seen = new Set<string>();
    const items: AttentionItem[] = [];
    const opened: AttentionItem[] = [];

    for (const item of raised) {
      // Defensive: an id collision would otherwise render twice.
      if (seen.has(item.id)) continue;
      seen.add(item.id);

      const previous = this.active.get(item.id);
      // A severity escalation counts as a new episode so it is announced again.
      const isNew = previous === undefined || previous.severity !== item.severity;
      const since = isNew ? now : previous.since;
      this.active.set(item.id, {
        since,
        severity: item.severity,
        title: item.title,
        source: item.source,
      });

      const enriched: AttentionItem = { ...item, since: new Date(since).toISOString() };
      items.push(enriched);
      if (isNew) opened.push(enriched);
    }

    const closed: ClosedAttention[] = [];
    for (const [id, entry] of [...this.active.entries()]) {
      if (!seen.has(id)) {
        this.active.delete(id);
        closed.push({ id, title: entry.title, source: entry.source });
      }
    }

    items.sort(bySeverityThenTitle);
    return { items, opened, closed };
  }

  /**
   * Severity each currently raised item was last reported at.
   *
   * This is the only view of tracker state callers need: `evaluateAttention`
   * takes it directly, and the ids are its keys.
   */
  get activeSeverities(): ReadonlyMap<string, AttentionSeverity> {
    return new Map([...this.active].map(([id, entry]) => [id, entry.severity]));
  }
}

/** Critical first, then warnings, then stable alphabetical order. */
function bySeverityThenTitle(a: AttentionItem, b: AttentionItem): number {
  if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
  return a.title.localeCompare(b.title);
}
