# BR-000 — Private Functional Alpha

**Status:** ACCEPTED
**Accepted:** 2026-08-26
**Project:** Braniac
**Target repository:** `https://github.com/invicta-ctrl/Braniac`
**Primary local root:** `D:\Documents\Braniac`

## Objective

Produce the first genuinely useful Braniac build in one bounded vertical implementation effort: a private, local-first, full-stack Mission Control that boots reliably, shows verified real local/project data, updates live, degrades cleanly when optional integrations are unavailable, and is structured for later Cloudflare remote access and eventual public installation.

The frontend may be visually basic in this alpha. Correct live data, responsiveness, reliability, clean architecture, and easy future redesign are higher priority than polish.

## Governing product principles

This specification specializes the authoritative Braniac roadmap baseline for the first runnable private alpha.

Braniac must preserve the responsibility split:

- ChatGPT / reasoning clients: reasoning and planning;
- Context Vault / repository governance: authority and routing;
- Cognee: associative long-term memory;
- Tokscale: usage/context telemetry;
- Astral Bridge: deterministic local repository/process/control surface;
- Braniac: normalized live state, visualization, interaction, and later safe commands.

Braniac must reference those systems rather than replace them.

## Hard constraints

### Zero-metered runtime

Normal Braniac operation must require zero metered AI inference, paid API calls, usage credits, or new paid SaaS infrastructure.

Do not add runtime dependencies on:

- OpenAI API;
- Anthropic API;
- Workers AI;
- paid vector databases;
- paid telemetry;
- paid authentication;
- usage-credit fallbacks;
- any equivalent metered AI service.

Existing owner-provided local services and free-tier/owner-existing Cloudflare transport may be integrated only when they remain optional and degradable.

### Local-first

The complete private-alpha monitoring experience must work from the local machine without Cloudflare.

Cloudflare readiness is required at the architecture/configuration level, but deployment is not required by this slice unless separately authorized.

### Real data only

Runtime screens must display verified live/cached state from actual adapters. Fixtures are allowed in tests and an explicit development/demo mode only. The normal runtime must never substitute fabricated values when a source is unavailable.

Unavailable data must be visibly represented as offline, disabled, stale, unknown, or degraded.

### Private now, public-ready later

The repository is private during this phase. Implementation must nevertheless avoid hard-coded owner secrets and unnecessary assumptions so a future public installer can be produced without rewriting the application.

### Figma deferred

No Figma workflow, Figma source-of-truth, or design synchronization is required. Live code is the active UI implementation surface for this alpha.

## Required functional scope

### 1. Runnable full-stack application

Implement one local Braniac runtime that serves or coordinates:

- frontend application;
- backend API;
- health endpoint;
- state aggregation;
- live event stream;
- adapter health;
- local configuration.

The chosen implementation should remain simple enough for a fresh clone to install and run predictably.

### 2. Frontend

Minimum top-level views:

- Overview;
- Projects;
- Machine;
- Activity;
- Settings.

Minimum behavior:

- responsive desktop and phone-sized layouts;
- fast navigation;
- loading, empty, stale, degraded, offline, and error states;
- clear source/freshness state where useful;
- no marketing/SaaS filler;
- no explanatory paragraphs for obvious controls;
- no dependency on Figma;
- no requirement for advanced animation or visual perfection.

### 3. Normalized shared state

Provider-native payloads must not become frontend contracts.

Establish versionable shared types/contracts for at least:

- `ProjectState`;
- `RepositoryRef` / Git state;
- `AdapterHealth`;
- `SystemMetric`;
- `ActivityEvent`;
- `AttentionItem`;
- normalized source/freshness metadata.

### 4. Required real adapters

#### System adapter — required

Expose real local machine data that can be obtained safely and deterministically, prioritizing:

- CPU usage;
- physical RAM used/total;
- commit/pagefile pressure when obtainable;
- disk headroom where useful;
- process summary / top memory consumers;
- Braniac process health.

GPU/VRAM/temperature may be added when a reliable local source is available, but must degrade cleanly when unavailable.

#### Astral adapter — required

Integrate against the currently available Astral Bridge surface rather than reimplementing Git/process control.

For the alpha, use Astral in a read/reference capacity to expose as much verified state as the current stable interface supports, including repository/workspace identity, health, branch/dirty state, current pointer/task where available, and owned process/service state.

Do not weaken Astral authorization or create a parallel arbitrary shell path.

### 5. Optional adapters

Attempt bounded integration only when a reliable local interface is discoverable and healthy:

- Cognee;
- Tokscale;
- model router;
- Context Vault if an authorized deterministic interface exists.

Failure or absence of any optional adapter must not block the alpha. Report its health accurately and continue.

Do not guess provider schemas or fabricate connectivity.

### 6. Projects

Display real read-only repository/project state for Braniac and other repositories available through the accepted Astral/project registry path.

At minimum when data is available:

- project/repository name;
- local root identity without leaking unnecessary sensitive detail remotely;
- branch;
- HEAD;
- dirty/clean state;
- ahead/behind if supported;
- current pointer/current task if supported;
- adapter source;
- freshness;
- disconnected/offline state.

Cross-repository state must remain isolated. No implicit writes.

### 7. Overview / Attention

Provide a basic operational Overview that prioritizes actionable exceptions and current activity over decorative metrics.

Useful initial attention rules may include:

- high RAM pressure;
- high commit pressure;
- required adapter offline;
- optional adapter degraded/offline;
- repository disconnected;
- dirty active repository;
- lost service/process health.

Thresholds must be centralized/configurable rather than scattered magic values.

### 8. Activity

Create one normalized recent activity stream capable of receiving meaningful events from the state layer.

The first alpha does not need permanent long-term event retention. Bounded in-memory/local retention is acceptable if restart behavior is explicit.

### 9. Live updates

Use server-sent events (SSE) for server-to-browser state/event updates unless implementation evidence proves another transport is materially better for the current scope.

Requirements:

- bounded sampling/update cadence;
- automatic browser reconnect behavior;
- delta/event updates where practical;
- no aggressive per-widget polling;
- stale/offline transitions when a source stops updating.

### 10. Local lifecycle and installation foundation

Provide Windows-first local operational scripts or equivalent commands for:

- install/bootstrap;
- start;
- stop;
- status/health where practical;
- doctor/diagnostics.

The private alpha installer may assume an owner/developer environment, but it must be designed so a future public installer can wrap the same lifecycle instead of bypassing it.

Installation must be idempotent or fail clearly without destroying an existing installation.

### 11. Configuration

Provide a documented example configuration without secrets.

Requirements:

- loopback bind by default;
- configurable port;
- configurable repository/project registration where needed;
- adapter enable/disable controls where useful;
- no committed credentials;
- no owner-specific absolute paths required for a generic fresh clone, although the owner's local defaults may be supplied through uncommitted local config.

### 12. Cloudflare readiness

Do not require Cloudflare to run locally.

Structure networking/auth boundaries so a later Cloudflare Tunnel + Access setup can publish the same local Braniac service without redesigning the core backend.

No public inbound arbitrary shell or machine-control port.

## Suggested repository shape

This structure is authoritative as an organizational baseline; implementation may add narrowly justified files/directories without an amendment.

```text
Braniac/
├── AGENTS.md
├── CLAUDE.md
├── .codex/
│   └── CURRENT.md
├── .claude/
│   └── README.md
├── docs/
│   ├── specs/
│   ├── architecture/
│   ├── operations/
│   └── decisions/
├── scripts/
├── src/
│   ├── client/
│   │   ├── app/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── lib/
│   │   └── styles/
│   ├── server/
│   │   ├── api/
│   │   ├── adapters/
│   │   │   ├── astral/
│   │   │   ├── system/
│   │   │   ├── cognee/
│   │   │   ├── tokscale/
│   │   │   └── model-router/
│   │   ├── events/
│   │   └── state/
│   └── shared/
│       ├── schemas/
│       └── types/
└── tests/
    ├── unit/
    ├── integration/
    ├── e2e/
    └── fixtures/
```

## Preferred technical direction

Unless verified repository/runtime constraints justify a different choice:

- TypeScript end-to-end;
- React frontend;
- Vite-based frontend/dev workflow;
- one Node-based local backend/runtime;
- lightweight CSS/Tailwind-style utility approach if useful;
- SSE for live updates;
- local-only persistence only where Braniac itself owns the data;
- no cloud database required for the private alpha.

Do not add a framework or dependency solely because it is popular. Keep the dependency surface small.

## Explicit non-goals for this alpha

- polished final design system;
- Figma parity or synchronization;
- native Windows/macOS/mobile app;
- Electron/Tauri wrapper;
- remote repository mutation;
- remote shell;
- deployment controls;
- Git staging/commit/push from the dashboard;
- long-term command audit system;
- complete Cognee memory explorer;
- advanced Tokscale efficiency analytics;
- full Context Vault governance UI;
- production-grade multi-user authorization;
- public installer distribution;
- all BR-000 through BR-012 roadmap capabilities.

## Verification requirements

Before the implementation can be called complete, provide concrete evidence for all applicable checks:

1. Fresh-clone dependency installation succeeds using documented steps.
2. Local Braniac starts without requiring optional adapters.
3. Health endpoint reports the Braniac runtime state.
4. Browser loads the frontend from the local runtime/development workflow.
5. Real machine telemetry is displayed.
6. Real Astral/repository state is displayed when Astral is available.
7. Missing optional adapters are represented accurately without taking down unrelated views.
8. Live state changes reach the browser without a page reload.
9. Typecheck passes.
10. Lint passes.
11. Unit/integration tests pass.
12. Production build passes.
13. No secrets or protected environment values are exposed in committed files or API payloads used by the UI.
14. Desktop and phone-sized responsive smoke passes.
15. Restart/start/stop/doctor flow works as implemented and documented.
16. Complete diff is reviewed against this specification.

If a verification item cannot apply because its supporting adapter is unavailable, record that explicitly; do not claim it passed.

## Stop conditions

Stop rather than improvise if:

- implementation would require a paid/metered runtime dependency;
- a destructive repository/system operation lacks an exact target and rollback;
- a security boundary must be weakened;
- the requested behavior exceeds this accepted alpha scope in a substantial way;
- repository state indicates concurrent unknown writes that cannot be preserved;
- a required adapter interface cannot be verified and implementing it would require guessing.

Do not stop merely because an optional adapter is offline. Preserve the working alpha and continue with the remaining accepted scope.

## Completion definition

The private alpha is successful when the owner can start Braniac locally, open one dashboard, and see truthful live machine and available project/Astral state with clear health/freshness, while optional integrations fail gracefully and the application remains structurally ready for later Cloudflare remote access and frontend refinement.
