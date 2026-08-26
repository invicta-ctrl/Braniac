# Braniac Repository Agent Policy

## Purpose

Braniac is a local-first, continuously usable AI Mission Control. It unifies live state from existing systems without replacing their authority: ChatGPT reasons, Context Vault governs, Cognee remembers, Tokscale measures, Astral Bridge performs deterministic local control, and Braniac normalizes and presents operational state.

This repository is currently private and owner-operated. It is expected to become public later, so implementation must avoid hard-coded owner secrets, private credentials, and unnecessary machine-specific assumptions.

## Authority order

Use this order for all work in this repository:

1. The owner's current explicit instruction.
2. The active accepted specification or approved amendment under `docs/specs/`.
3. This `AGENTS.md` and any more specific nested `AGENTS.md`.
4. `.codex/CURRENT.md` as the operational pointer to the active slice.
5. Current repository source, tests, and verified runtime evidence.
6. Durable governance/memory only as supporting context, never as a replacement for current repository authority.

If the active specification, target, or authority is missing or contradictory, stop before making a substantial behavior change and identify the exact gap.

## Mandatory start protocol

Before non-trivial work:

1. Read `.codex/CURRENT.md`.
2. Read only the active specification named there.
3. Inspect `git status` and preserve unknown work.
4. Read the minimum relevant files for the requested slice.
5. Confirm the requested change is authorized by the active specification.
6. Work on one focused vertical slice at a time.

Do not perform broad repository scans by default. Expand context only when required by dependencies, verification failures, security concerns, migrations, compatibility issues, or data invariants.

## Current product constraints

These constraints are non-negotiable unless an accepted amendment changes them:

- Local-first. Core Braniac functionality must work on the owner's machine without Cloudflare or another hosted dependency.
- Zero-metered runtime. Normal operation must not require paid API calls, usage credits, metered AI inference, or paid SaaS infrastructure.
- No runtime OpenAI API, Anthropic API, Workers AI, paid vector database, paid telemetry, or paid authentication dependency may be introduced without an accepted amendment.
- Existing local systems should be integrated rather than duplicated: Astral Bridge, Cognee, Tokscale, model router, repository state, and system telemetry.
- Braniac must display real data. Test fixtures and explicit development/demo mode are allowed; fabricated fallback data must never masquerade as live state.
- Every datum exposed to the UI should carry source/freshness semantics when practical: live, cached, stale, unknown, offline, or disabled.
- Optional adapter failure must degrade by capability rather than taking down the app.
- Cross-repository access is read/reference by default. No implicit writes across repositories or worktrees.
- Braniac must not become a second source of truth for repository state, project specifications, Context Vault governance, Cognee memory, or Tokscale telemetry.
- Figma is out of scope for the current private alpha unless the owner explicitly reauthorizes it.
- Frontend polish is secondary to verified functionality for the current alpha. Keep the UI clean, fast, responsive, professional, and easy to replace or refine later.
- Remote write/control features are out of scope for the current alpha. Establish read-only observation first.

## Architecture rules

Prefer one repository and one local Braniac runtime for the private alpha.

Frontend and backend must communicate through Braniac-owned normalized contracts rather than provider-native payloads.

Target shape:

```text
provider adapters
    -> state aggregator
    -> normalized state/events
    -> API + SSE
    -> frontend
```

Provider-specific code belongs under `src/server/adapters/`.

Shared contracts belong under `src/shared/` and must not import provider-specific implementation details.

The UI belongs under `src/client/` and should consume normalized Braniac contracts only.

Long-lived runtime state, caches, logs, and machine-specific configuration must not be committed to Git.

## Data and security rules

- Never commit secrets, API keys, cookies, tokens, private connector identifiers, or protected environment values.
- Redact sensitive environment/process data before exposing it through APIs or logs.
- Bind local services to loopback by default unless an accepted specification explicitly authorizes another interface.
- Treat repository paths, process arguments, environment data, and connector metadata as potentially sensitive.
- Commands targeting repositories or processes must always carry an exact target identity.
- Preserve one-writer-per-worktree semantics unless an accepted specification explicitly authorizes otherwise.
- Do not create arbitrary remote shell access.
- Do not weaken existing Astral or repository authorization boundaries to make a feature easier.

## Git and mutation safety

Preserve unknown work. Never silently discard, reset, clean, overwrite, or rewrite repository state.

Do not use destructive Git operations such as `reset --hard`, force push, broad clean operations, or history rewriting unless the owner explicitly authorizes the exact operation and a rollback path exists.

Review complete diffs before commit. Stage only intended files. Do not claim a commit, push, deployment, test pass, or external mutation unless it was actually verified.

## Implementation behavior

- Prefer small, explicit modules over framework-heavy abstractions.
- Avoid dependencies that do not materially simplify the current slice.
- Prefer deterministic local interfaces over AI-mediated runtime behavior.
- Use adapters so optional integrations can be disabled independently.
- Build loading, empty, stale, degraded, and offline states as first-class behavior.
- Use SSE for server-to-browser live state in the private alpha unless a verified requirement needs a different transport.
- Avoid constant aggressive polling when an event stream or bounded sampling loop can provide the same result.
- Keep backend and UI contracts versionable.
- Add regression tests for bugs when practical.
- Reuse verified evidence rather than rerunning expensive checks when source and external state are unchanged.

## Verification expectations

For implementation slices, run the relevant available checks and preserve concrete evidence. The intended baseline is:

- typecheck;
- lint;
- unit tests;
- integration tests for adapters/state normalization;
- build;
- health endpoint check;
- boot with optional adapters absent;
- stale/offline state verification;
- live event/SSE verification;
- multi-repository isolation where relevant;
- no secret exposure;
- responsive desktop/mobile smoke where relevant;
- restart/start/stop/doctor verification when runtime scripts exist.

Do not mark work complete because code merely exists.

## Blocker behavior

Solve ordinary implementation blockers autonomously when the solution stays inside the accepted scope and existing security boundaries.

Stop instead of improvising when:

- a substantial behavior change lacks accepted specification authority;
- the target repository/worktree is ambiguous;
- a write could affect multiple repositories unintentionally;
- required credentials/authorization are absent;
- a destructive operation lacks rollback/reversal;
- repository state contradicts the accepted plan;
- a security boundary would need to be weakened;
- the working baseline cannot be preserved.

An unavailable optional adapter is not a reason to stop the whole alpha. Mark it degraded/offline, keep unrelated capability working, and continue.

## Public-release readiness

Although the project is private today, code added now should make later public distribution straightforward:

- use `.env.example` or documented config rather than committed owner-specific values;
- isolate Windows-specific code behind clear modules where practical;
- keep installer scripts idempotent and diagnosable;
- provide a `doctor` command/script;
- make uninstall/repair feasible later;
- do not assume the owner repository layout is universal;
- document minimum supported dependencies when introduced.

## Frontend principles for the private alpha

The alpha frontend is an operational console, not a generic SaaS dashboard.

- No marketing copy, welcome banners, upgrade UI, decorative KPI filler, or explanatory paragraphs for obvious controls.
- Prefer compact status rows, clear hierarchy, progressive disclosure, drawers, and detail panels over endless cards.
- Problems and active work appear above healthy background information.
- Keep healthy state visually calm.
- Use animation only to communicate meaningful state change.
- Accessibility labels belong in code even when visible explanatory text is intentionally minimal.
- Desktop should be information-dense; mobile should be decision-dense.

## Completion discipline

Before declaring a slice complete:

1. Compare the result against every active acceptance criterion.
2. Review the complete diff.
3. Run the relevant verification set.
4. Confirm degraded/offline behavior for optional dependencies.
5. Record the next operational pointer in `.codex/CURRENT.md` when appropriate.
6. Commit/push only when authorized and only after the exact state is reviewed.
