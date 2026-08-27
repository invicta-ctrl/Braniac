import type { ProjectState } from '../../shared/types/core.js';
import { UNAVAILABLE, formatRelative } from '../lib/format.js';
import { projectTone } from '../lib/projects.js';
import { FreshnessTag, StatusDot } from './primitives.js';

/**
 * Detail panel for one repository.
 *
 * Read-only by construction: this slice observes repository state and exposes
 * no control that could stage, commit, push, or check anything out.
 */
export function ProjectDetail({
  project,
  onClose,
}: {
  project: ProjectState;
  onClose: () => void;
}) {
  const { repository, git, current } = project;

  return (
    <aside className="detail" aria-label={`${repository.name} detail`}>
      <header className="detail__head">
        <StatusDot tone={projectTone(project.status)} label={project.status} />
        <h2 className="detail__title">{repository.name}</h2>
        <span className="detail__status">{project.status}</span>
        <button type="button" className="detail__close" onClick={onClose} aria-label="Close detail">
          ✕
        </button>
      </header>

      <div className="detail__body">
        {project.note !== null && <p className="banner banner--warn">{project.note}</p>}

        <Section title="Repository">
          <Field label="Workspace" value={repository.rootDisplay} />
          <Field label="Branch" value={git.detached ? 'detached HEAD' : git.branch} />
          <Field label="HEAD" value={git.head} mono />
          <Field label="Upstream" value={git.upstream} />
          <Field
            label="Ahead / behind"
            value={git.ahead === null && git.behind === null ? null : `${git.ahead ?? 0} / ${git.behind ?? 0}`}
          />
          <Field
            label="Worktree"
            value={git.dirty === null ? null : git.dirty ? 'dirty' : 'clean'}
          />
          <Field
            label="Changed files"
            value={
              git.changedFiles === null
                ? null
                : `${git.changedFiles}${
                    git.additions === null && git.deletions === null
                      ? ''
                      : ` (+${git.additions ?? 0}/-${git.deletions ?? 0})`
                  }`
            }
          />
        </Section>

        {git.changedSample.length > 0 && (
          <Section title="Changed paths">
            <ul className="detail__list">
              {git.changedSample.map((path) => (
                <li key={path}>{path}</li>
              ))}
              {git.changedFiles !== null && git.changedFiles > git.changedSample.length && (
                <li className="detail__more">
                  +{git.changedFiles - git.changedSample.length} more
                </li>
              )}
            </ul>
          </Section>
        )}

        <Section title="Current work">
          <Field label="Specification" value={current.spec} />
          <Field label="Slice" value={current.slice} />
          <Field label="Step" value={current.step} />
          <Field label="Next action" value={current.nextAction} />
          <Field label="Recovery state" value={current.recoveryState} />
        </Section>

        <Section title="Target identity">
          <Field label="Project id" value={repository.projectId} mono />
          <Field label="Worktree root" value={repository.rootDisplay} />
          <Field label="Known via" value={originLabel(project.origin)} />
          <Field
            label="Registry"
            value={
              project.registry === null
                ? null
                : `${project.registry.label}${project.registry.authoritative ? '' : ' (non-authoritative)'}`
            }
          />
          <p className="note">
            Identity only. Braniac performs no repository writes, and selecting a project grants
            nothing.
          </p>
        </Section>

        <Section title="Source">
          <div className="kv">
            <dt className="kv__key">Reachable</dt>
            <dd className="kv__value">{project.reachable ? 'yes' : 'no'}</dd>
            <dt className="kv__key">Freshness</dt>
            <dd className="kv__value">
              <FreshnessTag source={project.source} />
            </dd>
            <dt className="kv__key">Collected</dt>
            <dd className="kv__value">{formatRelative(project.source.collectedAt)}</dd>
            <dt className="kv__key">Origin</dt>
            <dd className="kv__value">{project.source.origin}</dd>
            <dt className="kv__key">Workspace id</dt>
            <dd className="kv__value">{repository.workspaceId ?? UNAVAILABLE}</dd>
          </div>
        </Section>
      </div>
    </aside>
  );
}

/** Plain-language rendering of how Braniac knows about a project. */
function originLabel(origin: ProjectState['origin']): string {
  switch (origin) {
    case 'registered':
      return 'registry only — not currently readable';
    case 'discovered':
      return 'read live by a project source';
    default:
      return 'registry and live source';
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="detail__section" aria-label={title}>
      <h3 className="detail__section-title">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div className="detail__field">
      <span className="detail__label">{label}</span>
      <span
        className={`detail__value${mono === true ? ' detail__value--mono' : ''}${
          value === null ? ' detail__value--empty' : ''
        }`}
      >
        {value ?? UNAVAILABLE}
      </span>
    </div>
  );
}
