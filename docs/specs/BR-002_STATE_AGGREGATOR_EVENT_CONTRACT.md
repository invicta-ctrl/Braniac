# BR-002 — State Aggregator + Unified Event Contract Consolidation

**Status:** ACCEPTED
**Accepted:** 2026-08-27 (owner authorization)
**Implementation:** NOT STARTED
**Project:** Braniac
**Target repository:** `https://github.com/invicta-ctrl/Braniac`
**Conceptual product baseline:** `375edca7344fccb2c6c47aede0b61e23a562eae3` — BR-001 closure tip
**Repository baseline:** `ad65313316a08339706b11e438a3885f2172019c` — documentation-only BR-000B deferral descendant
**Branch:** `feature/br-002-state-event-contract`
**Active first slice:** BR-002-S1 — Versioned State Envelope + Adapter Health Contract

> Formalize and extend the existing Braniac state/event architecture into the
> stable normalized contract used by current and future adapters, while
> preserving the verified runnable alpha and BR-001 behavior.

## Authority and interpretation

This specification is the accepted authority for BR-002 and its first slice.
It formalizes and extends the existing architecture; it does not authorize a
rewrite.

Authority order within this phase:

1. the owner's current explicit instruction;
2. this accepted specification and approved amendments;
3. repository `AGENTS.md`;
4. `.codex/CURRENT.md`;
5. current source, tests, and verified runtime evidence.

Existing source is the technical baseline. Where this specification describes a
new contract, implementation must migrate the existing shape with compatibility
evidence rather than replacing working behavior for aesthetic reasons.

Only BR-002-S1 is active. Later slices remain directional until
`.codex/CURRENT.md` activates them.

## Roadmap position

```text
BR-000 / BR-000A   CLOSED
BR-001              CLOSED
BR-000B             ACCEPTED — DEFERRED
BR-002              ACCEPTED
BR-002-S1           ACTIVE — IMPLEMENTATION NOT STARTED
```

BR-000B remains preserved for later resumption and is not a product-code
dependency of BR-002.

## Objectives

BR-002 makes the current normalized state and transition architecture stable
enough for future adapters to plug in without provider-specific frontend
coupling, including:

- Tokscale;
- Context Vault;
- Cognee;
- Models/Agents;
- security;
- remote state;
- future Astral observability.

The phase must preserve local-first, zero-metered, read-only private-alpha
operation and truthful capability-local degradation.

# Part I — ALREADY VERIFIED

The following is existing behavior, not new BR-002 scope.

## Existing normalized state contract

`src/shared/types/core.ts` is already the frontend's normalized contract
boundary. Provider-native values must be converted under server adapters before
they reach the browser.

The current contract already provides:

- `CONTRACT_VERSION = "1.0.0"`;
- `contractVersion` in `BraniacState`, runtime health, and health responses;
- a single top-level `BraniacState` envelope with `generatedAt`, `runtime`,
  `system`, `projects`, `history`, `adapters`, `attention`, and
  `activity`;
- normalized `ProjectState`, `RepositoryRef`, `GitState`, and
  `ProjectCurrent`;
- project identity derived from the exact normalized workspace root;
- `SourceMetadata` with adapter, origin, collection time, freshness, age, and
  a redacted note;
- `AdapterHealth` with stable adapter identity, status, freshness,
  required/optional classification, last success/error timestamps, and
  redacted detail.

Current API tests assert contract version `1.0.0` on health and state responses.
SSE tests assert that the opening and subsequent state frames carry the same
normalized envelope.

## Existing source and freshness semantics

The current shared freshness vocabulary is:

```text
live
cached
stale
unknown
offline
disabled
```

The system and Astral adapters already derive freshness from collection time,
age, configuration, reachability, and whether data came from the current
sample. Project freshness is rebuilt when state is read so cached state ages
instead of remaining falsely live until the next provider sweep.

Current adapter status vocabulary is:

```text
healthy
degraded
offline
disabled
unconfigured
```

`unconfigured` is currently used as a pre-first-attempt/transitional outcome
by the Astral adapter. BR-002-S1 must reconcile that transitional state
deliberately; it must not silently mislabel an unknown startup state as healthy
or offline.

## Existing provider isolation

The current backend shape is already:

```text
provider adapters
    -> state aggregator
    -> normalized state/events
    -> REST + SSE
    -> frontend
```

Verified boundaries include:

- provider-specific code under `src/server/adapters/`;
- shared contracts under `src/shared/`;
- frontend consumers typed against `BraniacState` and other shared contracts;
- REST routes returning aggregator-owned normalized values;
- no provider token or native response object intentionally exposed to the
  frontend;
- Astral access restricted to the read-only `open_workspace`,
  `astral_resume`, and `show_changes` tool set.

## Existing state aggregation and boundedness

The current `StateAggregator` already:

- owns the normalized state envelope;
- keeps machine, deep-probe, and project sampling on bounded shared cadences;
- suppresses overlapping deep probes;
- relies on the Astral adapter's in-flight suppression for project sweeps;
- keeps history and activity in bounded ring buffers;
- bounds project discovery with `astral.maxProjects`;
- retains last-known project state through an Astral outage and marks it
  non-live;
- isolates one repository read failure from other repositories;
- derives runtime health from required adapters only;
- reports optional adapters as degraded/offline/disabled without taking down
  the runtime.

## Existing activity and SSE foundations

The current `ActivityEvent` already contains:

- a process-local unique event ID;
- timestamp;
- kind;
- severity;
- title;
- optional detail;
- source.

The current `ActivityLog` is bounded and in-memory. Callers record meaningful
transitions rather than every sample. Adapter, project, attention, runtime, and
stream lifecycle changes already produce activity events on change.

The runtime currently broadcasts:

- `state` SSE frames containing the normalized `BraniacState` envelope;
- `activity` SSE frames containing one `ActivityEvent`;
- one shared heartbeat timer for all clients;
- bounded socket buffering with slow-client eviction;
- automatic client cleanup and browser reconnect guidance.

## Preserved verified capabilities

BR-002 must preserve:

- real machine telemetry;
- Astral and project views;
- project selector and stable multi-repository isolation;
- REST and SSE;
- Attention foundation;
- Activity foundation;
- responsive desktop and mobile operation;
- optional-adapter degraded/offline/disabled behavior;
- loopback-first binding and read-only HTTP behavior;
- redaction and no-secret API guarantees;
- the current runnable alpha's startup, shutdown, doctor, and health behavior.

# Part II — BR-002 NEW WORK

## Versioned state contract

BR-002 must turn the existing version marker and TypeScript interfaces into an
explicit compatibility contract.

The stable state-envelope contract must define:

- the authoritative schema/version identifier;
- top-level required and optional fields;
- normalized project state;
- normalized adapter health;
- source attribution;
- freshness metadata;
- capability-local degraded/offline/disabled behavior;
- compatibility rules for current and future adapters;
- validation and failure behavior for malformed normalized state.

Compatibility rules:

1. `contractVersion` remains present on state, runtime health, and health
   responses unless a separately accepted migration proves a safe replacement.
2. Additive optional fields may remain within a compatible version only when
   old clients can ignore them safely.
3. Removing, renaming, retyping, or changing the meaning of a field requires a
   breaking version change and explicit migration evidence.
4. REST and SSE must agree on the state-envelope version and field semantics.
5. Unknown fields must not crash a compatible client.
6. An unsupported version must be surfaced truthfully; the client must not
   silently interpret it as the current contract.
7. Provider-native payload types must never become part of the shared contract.

## Adapter-health contract

The stable adapter-health outcome states are:

```text
healthy
degraded
offline
disabled
```

Their meanings are:

| Status | Meaning |
| --- | --- |
| `healthy` | Enabled and producing usable state within its declared freshness window. |
| `degraded` | Enabled and partially usable, stale, or failing only part of its capability. |
| `offline` | Enabled but currently unreachable or unable to produce usable state. |
| `disabled` | Intentionally disabled by configuration or owner intent; not a failure. |

BR-002-S1 must inventory the current `unconfigured` transition. It may retain
a distinct transitional/lifecycle representation only if the contract defines
its compatibility and UI meaning. Otherwise it must migrate it without
collapsing unknown startup state into a false healthy/offline claim.

Required invariants:

- adapter identity is stable and not a display label;
- required/optional classification remains explicit;
- status and freshness may differ but must never contradict each other without
  a documented transition rule;
- errors and detail are redacted and bounded;
- last-success and last-error times are nullable and truthful;
- one optional adapter's failure cannot change unrelated adapter state or crash
  the runtime.

## Unified event contract

BR-002 must consolidate activity and future event producers behind a versioned
Braniac event envelope. The target logical contract is:

```ts
interface BraniacEventEnvelope {
  schemaVersion: string;
  id: string;
  type: string;
  category: 'runtime' | 'system' | 'adapter' | 'project' | 'attention' | 'stream';
  occurredAt: string;
  source: {
    adapterId: string;
    origin: string;
  };
  target: {
    kind: 'runtime' | 'machine' | 'adapter' | 'project' | 'stream';
    id: string;
    projectId?: string;
  } | null;
  severity: 'info' | 'warning' | 'critical' | null;
  semantics: 'transition' | 'sample';
  dedupeKey: string | null;
  payload: Record<string, JsonValue>;
}
```

The exact TypeScript names may change during an accepted slice, but every
semantic field above must be represented.

Event rules:

- `id` identifies one emitted event and must be unique for the runtime
  lifetime;
- `schemaVersion` is independent of event ID and is validated;
- `type` is a stable machine-readable event type such as
  `adapter.status_changed`;
- `category` supports bounded filtering without parsing the type string;
- `occurredAt` is the producer-observed transition time in ISO format;
- `source` identifies the Braniac adapter/origin, not a provider-native object;
- `target` carries stable project/adapter/runtime identity where applicable;
- `severity` is nullable when severity is not meaningful;
- `semantics` distinguishes a state transition from a sample;
- `dedupeKey` is a stable semantic identity when deduplication applies;
- `payload` is JSON-safe, redacted, explicitly bounded, and specific to the
  normalized event type.

## Transition, sampling, and deduplication

A telemetry or provider poll is not automatically an activity event.

- Samples may update the state envelope and SSE `state` frames.
- Activity/event retention contains meaningful transitions only unless a future
  accepted scope explicitly introduces bounded sample events.
- Repeated observations of the same state must not append duplicate transition
  events.
- A transition dedupe identity must include schema version, event type, source,
  target identity, and the transition episode or resulting state.
- Event ID is not the dedupe key.
- Recovery is a new transition and must not be suppressed by the earlier
  failure's dedupe identity.
- In-flight suppression must prevent concurrent provider calls from generating
  duplicate transition events.
- Retry or reconnect behavior must not create event storms.

## Freshness contract

The existing freshness vocabulary is preserved and formalized:

| Freshness | Required interpretation |
| --- | --- |
| `live` | Current successful observation inside the declared live window. |
| `cached` | Last-known-good observation still inside its acceptable cache window, but not from the current collection. |
| `stale` | Last-known-good observation older than its declared freshness window. |
| `unknown` | Enabled/reachable or not yet attempted, but no trustworthy value exists. |
| `offline` | Enabled source is unreachable or failing and no current value is available. |
| `disabled` | Capability is intentionally disabled. |

Invariants:

- cached and stale values never masquerade as live;
- age is derived from the last successful collection, not envelope generation;
- collection time and age remain nullable when unknown;
- disabled is intentional state, not an error;
- provider outage may retain last-known data only with non-live freshness;
- different fields may age independently when their collection cadences differ.

## Bounded state

BR-002 must make every retained or provider-fed collection explicitly bounded:

- telemetry history;
- activity/event retention;
- event payload serialized size;
- event title/detail strings;
- changed-path samples;
- project count;
- per-provider cached records;
- SSE client write buffers;
- malformed-provider diagnostics;
- retry and in-flight work.

Bounds must be configuration-backed or constant, tested, and safe under repeated
polling, reconnects, malformed payloads, provider outage, and restart. No new
BR-002 path may introduce unbounded arrays, maps, queues, logs, or retry loops.

Malformed provider input must:

1. stay behind the adapter boundary;
2. produce a redacted capability-local degraded/offline result;
3. preserve unrelated state;
4. avoid poisoning the last-known-good cache;
5. avoid creating repeated activity events for the same failure episode.

## Provider isolation

All provider-native response types remain behind adapter boundaries.

Frontend code must not import or depend on:

- Astral-native payloads;
- Cognee-native payloads;
- Tokscale-native payloads;
- Context Vault-native payloads;
- Model Router-native payloads.

Future adapters normalize into Braniac contracts before state or events leave
the backend. Braniac does not become a second authority for provider-owned
state; source identity and freshness remain visible.

## Backward preservation and migration

BR-002 implementation must preserve the current runnable behavior while
contracts evolve.

Required migration discipline:

- inventory every current producer and consumer before changing a shared field;
- add compatibility tests before removing a transitional shape;
- prefer adapters or conversion functions over provider-specific branching in
  UI code;
- keep REST and SSE behavior stable unless the active slice explicitly changes
  it;
- preserve current event/activity display while migrating its backing envelope;
- do not require later-roadmap adapters merely to validate BR-002;
- do not discard working BR-000A/BR-001 architecture to obtain a cleaner shape.

# Part III — Slices

## BR-002-S1 — Versioned State Envelope + Adapter Health Contract

**Status:** ACCEPTED — ACTIVE PLANNING SCOPE
**Implementation:** NOT STARTED

### Objective

Stabilize the normalized top-level state and adapter-health contracts without
changing the product's fundamental behavior.

### In scope

1. inventory the existing `BraniacState`, `RuntimeHealth`,
   `HealthResponse`, `SourceMetadata`, and `AdapterHealth` producers and
   consumers;
2. establish explicit state-contract/schema versioning and compatibility rules;
3. consolidate source and freshness semantics;
4. formalize healthy, degraded, offline, and disabled adapter behavior;
5. reconcile the current `unconfigured` transitional state;
6. remove only genuinely duplicated/transitional contract shapes when safe;
7. preserve API, SSE, and frontend behavior;
8. add regression and compatibility tests for the stable contract;
9. document migration behavior required by later BR-002 event work.

### Out of scope for S1

- unified event-envelope implementation beyond the minimum compatibility seam;
- broad event producer rewrites;
- provider feature expansion;
- UI redesign;
- later BR-002 slices;
- BR-003+ work.

### S1 deliverables

- accepted inventory of current state/health producers and consumers;
- explicit version and compatibility policy in code and tests;
- consolidated state-envelope and adapter-health contract;
- compatibility/migration notes for existing REST, SSE, and frontend consumers;
- regression evidence for required, optional, disabled, stale, degraded,
  offline, and startup/transitional states;
- updated pointer and checkpoint when implementation is separately authorized.

### S1 acceptance criteria

- current state and health endpoints retain truthful normalized behavior;
- SSE state frames remain compatible with the accepted version policy;
- current frontend views continue to render without provider-native coupling;
- adapter status and freshness combinations are defined and tested;
- unsupported/malformed versions fail truthfully and locally;
- no optional adapter can take down the runtime;
- no secrets, raw provider payloads, or unbounded diagnostics enter the contract;
- BR-000A/BR-001 capabilities and multi-repository isolation remain intact;
- no event-envelope work beyond the S1 seam is pulled forward.

### S1 verification requirements

At minimum:

- typecheck;
- lint;
- unit tests for version, freshness, adapter-status, and compatibility logic;
- integration tests for `/api/health`, `/api/state`, `/api/projects`, and
  SSE state frames;
- required-adapter degraded/offline behavior;
- optional-adapter degraded/offline/disabled behavior;
- stale/cached state never reported as live;
- malformed normalized/provider input remains capability-local;
- current frontend smoke on desktop and mobile;
- multi-repository isolation regression;
- bounded history/activity/SSE resource regression;
- no-secret and provider-payload exposure scan;
- build;
- `git diff --check` and complete logical diff review.

## Directional later slices

These are names and boundaries only. They are not active authority.

- **BR-002-S2 — Unified Event Envelope + Deduplication**
- **BR-002-S3 — Cache/Freshness Consolidation + Provider Isolation**
- **BR-002-S4 — Full Compatibility / Degraded-Path Closure**

# Explicit BR-002 exclusions

BR-002 does not authorize:

- BR-003 runtime/service hardening;
- BR-004 machine/process expansion;
- BR-005 Tokscale usage intelligence;
- BR-006 Context Vault UI/integration;
- BR-007 full Cognee memory integration;
- BR-008 Models/Agents expansion;
- AB-C01 implementation;
- remote read;
- remote commands;
- Cloudflare relay;
- arbitrary repository writes;
- production or public release;
- broad frontend redesign;
- duplicated provider backends;
- Cognee/Ollama repair or BR-000B implementation.

# Verification and completion

Before any BR-002 slice is closed:

1. compare the result with every active acceptance criterion;
2. review the complete logical diff;
3. run the relevant verification set;
4. prove degraded/offline behavior for optional dependencies;
5. confirm no later-roadmap scope was introduced;
6. update `.codex/CURRENT.md` and the required checkpoint;
7. commit and push only intended files;
8. verify local, upstream, and direct-remote parity.

Specification adoption itself is documentation-only. Its acceptance requires:

- specification and pointer agreement;
- verified baseline and branch references;
- no product-source changes;
- no secret or machine-private value introduction;
- `git diff --check`;
- complete diff review;
- commit, push, and parity verification.

# Stop conditions

Stop rather than improvise if:

- authority, baseline, branch, or active slice becomes contradictory;
- another writer modifies the worktree or active pointer;
- accepted existing behavior would need to be discarded;
- provider-native payloads would need to cross the shared boundary;
- a security, privacy, redaction, or repository isolation boundary would weaken;
- migration compatibility cannot be demonstrated;
- retained state or event growth cannot be bounded;
- a later-roadmap capability becomes required to complete the active slice;
- another repository or provider requires mutation;
- verification fails.

# Adoption decision

This specification and BR-002-S1 planning scope are accepted under the owner's
2026-08-27 authorization.

BR-002-S1 product implementation is **not authorized in this session** and has
not started. The next action is a new owner-authorized execution session for
BR-002-S1.
