# Braniac Current Work Pointer

**State:** BR-002 ACCEPTED — BR-002-S2 COMPLETE; implementation VERIFIED
**Previous specification:** `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md` (ACCEPTED, CLOSED)
**Previous specification:** `docs/specs/BR-001_ASTRAL_MULTI_REPOSITORY_REGISTRY.md` (ACCEPTED, CLOSED)
**Deferred specification:** `docs/specs/BR-000B_COGNEE_POWER_MODES.md` (ACCEPTED — DEFERRED)
**Active specification:** `docs/specs/BR-002_STATE_AGGREGATOR_EVENT_CONTRACT.md` (ACCEPTED)
**Active slice:** none — `BR-002-S2` is closed; later slices require new owner authorization
**Working branch:** `feature/br-002-state-event-contract`
**Repository baseline:** `ad65313316a08339706b11e438a3885f2172019c` — documentation-only BR-000B deferral descendant
**Product baseline:** `375edca7344fccb2c6c47aede0b61e23a562eae3` — BR-001 closure tip
**Working tree:** BR-002-S2 implementation and durable closure
**Verification:** PASS — full S2 static, unit/integration, build, browser, lifecycle, contract, dedupe, boundedness, and degraded-path gates
**Active writer:** single writer in `D:\Documents\Braniac`; no second worktree

| Slice | Status |
| --- | --- |
| `BR-000A-S1` — Runnable Local Runtime + Machine Telemetry | COMPLETE |
| `BR-000A-S1R` — Baseline stabilization and closure | COMPLETE |
| `BR-000A-S2` — Astral + Multi-Repository Real State | COMPLETE |
| `BR-000A-S3` — Alpha Completion and Degraded-Path Closure | COMPLETE |
| `BR-000B` — Cognee Power Modes | ACCEPTED — DEFERRED; NOT BLOCKING |
| `BR-002-S1` — Versioned State Envelope + Adapter Health Contract | COMPLETE — VERIFIED |
| `BR-002-S2` — Unified Event Envelope + Deduplication | COMPLETE — VERIFIED |

**Slice commits:** `696903a` (BR-002-S2 implementation), `3291e96` (BR-002-S1 implementation), `223ea89` (S1 implementation), `8319ef5` (S1 pointer), `839df6e` (S1 post-review fixes), `15c642f` (S1 pointer update), `a5866e5` (S1R closure), `a87fca5` (S1R pointer), `bef501a` (S2 implementation), `2383fdc` (S2 closure + verification-check fixes), `ec78476` (S2 auth-vs-absent detail fix), `b7a3c17` (S2 pointer), `af011e1` (S3 closure), `7586148` (S3 pre-contact fix)

## Completed: BR-002-S2 — Unified Event Envelope + Deduplication

**Owner authorization:** verified in the owner-started Codex Desktop session on 2026-08-28
**Starting baseline:** `f76b078a3de3ed8b1b25d33c3fb79a207ea4984f`
**Implementation commit:** `696903a1fc4f1eaaeef527ab6353e324e538c6df`
**Status:** COMPLETE
**Event schema version:** `1.0.0` (independent of state contract `1.0.0`)
**Current step:** BR-002-S2 closed
**Next action:** await owner authorization or activation of a later BR-002 slice

Delivered:

- one validated `BraniacEventEnvelope` contract with every accepted semantic field;
- independent event schema versioning and truthful malformed/unsupported rejection;
- bounded, JSON-safe payload normalization with sensitive-field redaction;
- centralized transition deduplication with bounded LRU state;
- duplicate suppression across repeated observations and reconnect/retry paths;
- recovery followed by a later failure preserved as a new transition episode;
- runtime, adapter, project, attention, and stream producers migrated behind the envelope;
- additive `events` state collection plus versioned SSE `event` frames;
- unchanged state contract `1.0.0`, `activity` projection, and activity display;
- no sample-event retention, provider expansion, UI redesign, or later-slice work.

Verification against the implementation commit source:

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test -- --reporter=dot` | pass — 269 tests, 17 files |
| `npm run build` | pass — server and client production builds |
| `npx playwright test --reporter=line` | pass — 62 passed, 2 expected project skips |
| Focused event/API/SSE/project run | pass — 81 tests, 6 files |
| Event compatibility | pass — accepted version, unsupported version, malformed fields, category/type agreement, additive payload fields |
| Deduplication | pass — repeated state suppressed, recovery emitted, later failure emitted, sample retention rejected |
| Boundedness and redaction | pass — payload dimensions/bytes, dedupe map, retention, SSE resources, and sensitive fields |
| REST and SSE migration | pass — matching activity/event identities and validated event frames with compatibility frames preserved |
| Degraded/offline and multi-repository isolation | pass — optional outage remains capability-local; project recovery does not storm |
| Provider isolation and credential scan | pass — no client provider-native coupling or high-confidence staged credential match |
| `git diff --cached --check` and complete staged diff review | pass |
| stop/start/status and `npm run doctor` | pass — healthy on loopback; 0 failures, expected Astral warnings |

Current-machine limitation: Astral's configured credential file remains
absent, so the live adapter is offline. The unchanged simulated two-repository
integration path passed isolation, outage, recovery, deduplication, and SSE
regressions. No Astral configuration, credential, repository, or provider state
was changed.

`BR-002-S3` and `BR-002-S4` are not active and were not started.

## Completed: BR-002-S1 — Versioned State Envelope + Adapter Health Contract

**Implementation commit:** `3291e96`
**Status:** COMPLETE
**Contract version:** `1.0.0` (unchanged; no breaking semantics introduced)
**Current step:** BR-002-S1 closed
**Next action:** await owner authorization or activation of a later BR-002 slice

Delivered:

- a deterministic shared compatibility boundary for normalized state and health;
- explicit accepted-version, additive-field, malformed-state, and unsupported-version behavior;
- one status/freshness compatibility matrix and one outcome derivation helper used by system and Astral;
- the four stable outcomes (`healthy`, `degraded`, `offline`, `disabled`) with `unconfigured` retained only as the `1.0.0` pre-attempt/not-implemented transition paired with `unknown` freshness;
- consistent top-level, runtime, health, REST, and SSE contract-version semantics;
- frontend rejection of malformed or unsupported state frames with a visible error while last-known-good state remains intact;
- an exact producer/consumer migration map and S2 compatibility boundary in `docs/architecture/BOUNDARIES.md`;
- no unified event-envelope or later-slice implementation.

Verification against the final implementation source:

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test -- --reporter=dot` | pass — 261 tests, 16 files |
| `npm run build` | pass — server and client production builds |
| `npx playwright test --reporter=line` | pass — 62 passed, 2 expected desktop/mobile project skips |
| Focused contract/adapter/API/SSE run | pass — 61 tests |
| Contract compatibility | pass — accepted version, additive unknown fields, unsupported version, malformed state, state/runtime agreement, health agreement |
| Adapter transitions | pass — required/optional healthy, degraded, offline, disabled, pre-attempt, first-attempt failure, and recovery |
| Freshness | pass — live, cached, stale, unknown, offline, disabled and contradiction rejection |
| REST and SSE | pass — decoded normalized envelopes and advancing SSE state frames |
| Degraded/offline | pass — optional outage remains capability-local; system telemetry and runtime remain healthy |
| Multi-repository isolation | pass — unchanged two-repository integration regression; no project aggregation code changed |
| Provider isolation | pass — no frontend provider-native imports or payload types found |
| Secret safety | pass — endpoint safety tests plus staged high-confidence credential scan with no matches |
| Bounded resources | pass — retained history, activity, SSE client/timer, reconnect, and recovery regressions |
| `git diff --cached --check` and complete staged diff review | pass |
| `npm run doctor` | pass — 0 failures; expected warnings for unavailable Astral credential/runtime |
| stop/start/status and live `/api/health` | pass — restarted proven-owned runtime; healthy on loopback, contract `1.0.0`, system healthy, Astral offline and isolated |

Current-machine limitation: Astral's configured credential file is absent, so
the real two-repository live state could not be re-observed during this closure.
This is an optional-adapter degraded condition, not an S1 blocker. The unchanged
project path passed its two-repository isolation, outage, recovery, and browser
regressions; prior BR-001 live evidence remains the authoritative real-provider
baseline. No Astral configuration, credential, repository, or provider state was
changed.

`BR-002-S2` is not active and was not started.

## Deferred: BR-000B — Cognee Power Modes

**Disposition:** ACCEPTED — DEFERRED
**Reason:** machine prerequisite remains unresolved
**Implementation:** NOT STARTED
**Blocking BR-002+:** NO

Fresh read-only reconciliation on 2026-08-27 confirmed Ollama 0.32.5 with
zero installed and zero loaded models; Cognee still declares
`qwen2.5:3b-instruct`, records `state: "failed"` with `server_pid: 0`, and
has no healthy listener on 127.0.0.1:8011. Its five-minute health task remains
enabled and its latest run failed. No model was installed or changed, no
scheduler state was mutated, and shared Ollama/model-router state was left
untouched.

The accepted specification and branch are preserved for later resumption.
BR-002 is now accepted independently; BR-000B remains deferred and non-blocking.

## Accepted: BR-002 — State Aggregator + Unified Event Contract Consolidation

**Specification:** `docs/specs/BR-002_STATE_AGGREGATOR_EVENT_CONTRACT.md`
**Status:** ACCEPTED
**Baseline:** `ad65313316a08339706b11e438a3885f2172019c`
**Branch:** `feature/br-002-state-event-contract`
**Active slice:** `BR-002-S1` — Versioned State Envelope + Adapter Health Contract
**Current step:** specification adopted; implementation not started
**Verification status:** PASS — specification and pointer agree; documentation-only diff; diff check clean
**Next action:** begin BR-002-S1 implementation in a new owner-authorized execution session

The specification distinguishes already-verified BR-000A/BR-001 behavior from
new BR-002 work, preserves REST/SSE/frontend and multi-repository behavior,
formalizes version, health, freshness, boundedness, provider isolation, and
event semantics, and names only BR-002-S1 as active. BR-002-S2 through S4 remain
directional and are not active authority.

**Implementation started:** NO

## Completed: BR-000A-S1 — Runnable Local Runtime + Machine Telemetry

Braniac now installs, starts, and serves a working local Mission Control that shows truthful live state for the owner's machine.

Delivered:

- one Node backend (`node:http`) serving `/api/health`, `/api/state`, `/api/system`, `/api/config`, and an SSE stream at `/api/events`, plus the built frontend;
- versioned normalized contracts under `src/shared/` carrying source and freshness (`live | cached | stale | unknown | offline | disabled`) on every value;
- the required real system adapter: CPU, physical memory, commit charge, disk, uptime, logical CPU count, process summary and top memory consumers, and NVIDIA GPU load/VRAM/temperature where available;
- process data redacted at the adapter boundary to pid, bounded executable name, memory, and CPU seconds;
- one aggregator with exactly two timers for the whole process (2s `node:os` sample, 15s out-of-process probe) and bounded history/activity retention;
- a centralized attention engine with configurable thresholds and a release band, plus a bounded activity stream of real transitions only;
- Overview, Machine, and Settings views, responsive from desktop to phone width, fed by a single SSE stream;
- the Windows-first lifecycle: `install-local`, `start`, `stop`, `status`, `doctor`, with proven-ownership process handling.

## Verification summary (BR-000A-S1)

All of the following were executed and passed on this machine:

| Gate | Result |
| --- | --- |
| Fresh dependency install (`node_modules` and lockfile removed, `npm install`) | pass — 215 packages, 0 vulnerabilities |
| `npm run typecheck` (server, client, test projects) | pass |
| `npm run lint` | pass |
| `npm test` (unit + integration) | pass — 134 tests, 8 files |
| `npm run build` | pass — server `tsc`, client Vite bundle |
| `npx playwright test` (desktop 1440×900 + Pixel 5) | pass — 15 tests, 1 skipped (desktop-only project skip) |
| Local startup / health endpoint | pass — `status healthy`, contract `1.0.0` |
| Real machine telemetry | pass — Ryzen 7 5800H / 16 logical CPUs, 24.8 GB of 31.4 GB RAM, commit 55.7 GB of 127.4 GB, volume D: 526.9 GB of 931.3 GB, 526 processes, RTX 3060 at 23% / 3.7 GB VRAM / 77 °C |
| SSE live update | pass — new frames every 2 s with advancing sample counter and no navigation |
| SSE disconnect cleanup | pass — client count returns to baseline; heartbeat timer released; 30 connect/disconnect cycles leave no accumulation |
| Stream loss and recovery in a real browser | pass — backend stopped mid-session raises a critical item and recovers without reload |
| Responsive smoke | pass — 0 px horizontal overflow at phone width; bottom tab navigation works |
| `doctor` / `start` / `status` / `stop` / restart | pass — via npm scripts and the PowerShell wrappers |
| Resource soak (~4 minutes, 30 reconnects) | pass — RSS 78.1 → 78.7 MB, heap ~9 MB, history capped at 120 samples |
| Secret / machine-specific data scan of tracked files | pass — no credentials, tokens, or owner paths |
| `git diff --check` and complete diff review | pass |

Defects found during verification, all fixed and covered by regression tests:

- attention items flapped on and off when a value sat on a threshold (fixed with a configurable release band);
- the same items flapped between `warning` and `critical` under real load near the critical threshold (fixed by relaxing only the boundaries an item can fall back across);
- an ownership-record write ordering race briefly left a live runtime unattributable to `status`/`stop`;
- `EventSource` cannot detect a silently dropped socket, which would have let the console present stale values as live (fixed with a client watchdog);
- utilization bars animated `width`, relaying out on every sample (now a composited `transform`).

## Completed: BR-000A-S1R — Baseline stabilization and closure

A bounded pass to confirm the S1 baseline is trustworthy before S2 begins, and to finish the loose ends left by the S1 post-review fixes. No feature work.

Reconciled:

- the attention hysteresis contract is now a single interface. `evaluateAttention` takes `activeSeverities`, and the tracker exposes only that map; the transitional `activeIds` accessor, read by nothing but one test, was removed.
- the metric bar clamp moved out of JSX into `barScale` in `src/client/lib/metrics.ts`. The inline version rejected every non-finite input, which also collapsed `+Infinity` to an empty bar; only `NaN` needs guarding, because `Math.min`/`Math.max` propagate it while infinities clamp correctly.

Verification re-run in full against the current tree:

| Gate | Result |
| --- | --- |
| `npm run typecheck` (server, client, test projects) | pass |
| `npm run lint` | pass |
| `npm test` | pass — 145 tests, 9 files |
| `npm run build` | pass |
| `npx playwright test` | pass — 17 tests, 1 skipped |
| `npm run doctor` | pass — 0 failures, 0 warnings |
| `npm run status` / stop / start / restart | pass — single owned runtime, ownership verified via `/api/health` |
| Runtime health after rebuild | pass — `healthy`, contract `1.0.0`, system adapter healthy |
| Real telemetry after rebuild | pass — CPU 21.4%, RAM 88.8%, commit 45.8%, GPU 32%, 584 processes |
| Single listener on the configured port | pass — a second bind is refused with `EADDRINUSE` |
| SSE | pass — 10 frames over 14 s, sample counter 11 → 19 |
| SSE cleanup | pass — attached client count returns to baseline after disconnect |
| Attention stability under real load | pass — held one state (`memory.physical.pressure:warning`) for the whole window at 88.8% RAM, appending zero activity events; this is the band that previously flapped |
| Bounded retention | pass — history tracks the ring bound, activity bounded |
| Runtime memory | pass — RSS 77.4 MB, heap 8.9 MB, consistent with the S1 soak |
| `git diff --check` and complete diff review | pass |

Regression coverage added: `barScale` clamping, fractional precision, `NaN` and infinity handling, metric/adapter tone derivation, and attention merge ordering (`tests/unit/metric-view.test.ts`); plus a browser assertion that every bar's rendered fill matches its `aria-valuenow` within a pixel, never exceeds its track, is anchored left, and animates `transform` rather than `width`.

## Completed: BR-000A-S2 — Astral + Multi-Repository Real State

Braniac is now aware of the development environment, not only the machine it runs on.

### Astral integration

- **Interface:** MCP over the local Astral HTTP runtime — `GET /healthz` for the heartbeat and allowed-root registry, `POST /mcp` (Streamable HTTP) for tools. Verified against **Astral Bridge 0.31.0**, `runtime_source: repository-native`.
- **Client:** `src/server/adapters/astral/client.ts`, ~300 lines of JSON-RPC. No new runtime dependency; Braniac still ships zero.
- **Tools used, read-only:** `open_workspace`, `astral_resume`, `show_changes`. An integration test asserts the exact call set, so a future change cannot widen it quietly. No write, staging, commit, push, branch, managed-process, or handoff tool is reachable from Braniac.
- **Auth:** optional bearer token read from the environment variable named by `astral.tokenEnvVar`. Never written to configuration, logged, or returned by any endpoint; `/api/config` reports only whether it is set.
- Works against Astral's default `standard` tool mode; `full` is not required.

### Delivered

- normalized `RepositoryRef`, `GitState`, `ProjectCurrent`, and `ProjectState` contracts, with `projects` added to the state envelope and a `/api/projects` route;
- project identity as a hash of the normalized absolute root, so two worktrees or two identically named repositories can never share state;
- a project source on its own 15s timer with in-flight suppression, which cannot delay the 2s machine loop and is not armed at all when disabled;
- Projects view with a read-only detail panel, and the standalone Activity view with filtering;
- Overview extended with a project summary and real Astral adapter health;
- project transition events (connected, branch changed, HEAD changed, dirty/clean, slice changed, degraded/recovered, disconnected) emitted on change only;
- attention rules for a disconnected, blocked, or stale project, and a **warning** — never critical — for an enabled-but-offline optional source.

### Real multi-repository evidence

Two independent repositories, read simultaneously through one Astral runtime:

| | Braniac | Astral Bridge |
| --- | --- | --- |
| projectId | `prj_47559d093a846f92` | `prj_0cbf7d870d7402b8` |
| workspace | `ws_d4a4e998246ab81fc1b106ad` | `ws_8ff402470df0f4269ac1252d` |
| branch | `feature/br-000-private-alpha` | `feature/ab-002-chatgpt-control-surface` |
| HEAD | `a87fca5f37ec…` | `c04e56ad21b3…` |
| upstream | none | `origin/feature/ab-002-chatgpt-control-surface` |
| worktree | dirty (S2 work in progress) | dirty, 4 files, +292/−22 |
| current slice | none recorded | `AB-002.3 → AB-002.8 Autonomous Completion` |
| recovery | `MISSING` | `VALID` |

Distinct ids, branches, and HEADs; no field of one repository appeared on the other. Neither repository is named anywhere in Braniac's product code — both appear because Astral lists them as allowed roots.

### Outage and recovery, verified against the live runtime

Stopping the real Astral process mid-session and restarting it:

| Phase | Braniac | System adapter | Astral | Projects |
| --- | --- | --- | --- | --- |
| before | healthy | healthy | healthy | `active` / live |
| during outage | **healthy** | **healthy** | offline | `offline` / offline, values retained but never labelled live |
| after restart | healthy | healthy | healthy | `active` / live |

Recovery was automatic with no Braniac restart. Machine sampling continued throughout (sample counter 528 → 536 during the outage). The whole cycle produced 6 transition events, not one per poll, and attention raised warnings only.

### S2 verification

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass — 216 tests, 13 files (was 145) |
| `npm run build` | pass |
| `npx playwright test` | pass — 28 passed, 2 skipped with a project source reachable; 26 passed, 4 skipped without one (the project-dependent specs skip with a stated reason rather than failing). Stable across repeat runs. |
| `npm run doctor` / `status` | pass |
| Real multi-repository state | pass — see table above |
| Astral outage / recovery | pass — see table above |
| SSE propagation of project state | pass — projects arrive in stream frames with no client request |
| Machine telemetry unaffected | pass — S1 views and cadence unchanged |
| Secret scan of every endpoint | pass — no token in `/api/state`, `/api/projects`, `/api/config`, `/api/health` |
| `git diff --check` and full diff review | pass |

Resource behaviour: one added timer (three total: fast, deep, Astral), bounded history (capped at 120), bounded activity, projects bounded by `astral.maxProjects`, stream clients return to zero after 20 reconnect cycles.

Two defects were found and fixed during verification:

- **stream-event noise** — a page-reload cycle recorded two activity entries each time, so 20 reconnects filled the bounded log with 40 stream events and would have evicted real ones. Stream attach/idle is now rate-limited to one entry per quiet period; the same soak now records 8 events instead of 45.
- **a literal NUL byte** in `tests/integration/api.test.ts`, present since S1, which made Git treat the file as binary and excluded it from textual diff review. Removed, and the assertion it sat in rewritten so it cannot silently become a no-op.


## Completed: BR-000A-S3 — Alpha Completion and Degraded-Path Closure

A closure and reliability slice. No new product surface: it proved the accepted
BR-000A criteria that were implemented but never demonstrated, and fixed the
defects that surfaced while doing so.

### Defects closed

1. **Sustained CPU load flapped.** The live activity log showed the same item
   raised and cleared four times in five minutes. Hysteresis had been applied to
   the threshold but not to the *window*, so a single dip below it cleared a
   windowed rule outright. Raising and releasing are now asymmetric: raising
   needs the whole window at or above the threshold, releasing needs the whole
   window back below the release threshold. An unreadable sample can no longer
   raise or clear the item.
2. **Cleared attention events lost their source.** `attention.cleared` recorded
   no source, so Activity attributed every clearance to the runtime while its
   matching raise was attributed to the adapter. The source now travels with the
   closure.
3. **Astral was declared absent before being contacted.** Between startup and
   the first completed sweep the adapter reported "No Astral runtime at
   <endpoint>", asserting something it had not tested. It now reports that it is
   contacting the endpoint until an attempt completes. Found by the fresh-clone
   verification, which queries health immediately after start.
4. **Degraded-path browser coverage skipped itself.** The project browser tests
   skipped whenever no live Astral happened to be running — proving nothing
   about the case they existed to cover. They now run against a Braniac process
   driven by a fixture the test controls, so nothing is environment-dependent.

### Degraded-path matrix — verified in a real browser

Each row is a Playwright test in `tests/e2e/degraded-paths.spec.ts`, driving a
dedicated Braniac process against a controlled project source.

| Condition | Result |
| --- | --- |
| healthy | repositories render with real branch, HEAD, upstream, dirty state |
| unavailable at startup | Braniac boots and stays `healthy`; Projects explains the absence |
| becomes unavailable after startup | rows remain, labelled `offline`; no `live` tag anywhere; Machine unaffected |
| malformed response | bounded `degraded` state, distinct from absent; no page error |
| timeout / slow source | last reading ages out and is labelled `stale`, never `live` |
| adapter disabled | stable `disabled` state; nothing raised in attention |
| recovery | returns to `live` with no reload (navigation count stays 1) |
| any state | no infinite loader on any of the five views |

Also asserted: an offline *optional* adapter is a warning and never critical,
and the runtime itself continues to report `healthy`.

### Verification (BR-000A-S3)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass — 223 tests, 13 files (was 216) |
| `npm run build` | pass |
| `npx playwright test` | pass — 48 passed, 2 skipped (both mobile-only tests skipped in the desktop project; no environment-dependent skips remain) |
| **Fresh clone install** (accepted item 1, previously unproven) | pass — cloned to a temp directory with no `node_modules` and no `config/local.json`; `install-local` → `doctor` (0 failures, 0 warnings) → `typecheck` → `lint` → `build` → `start` → health → `status` → `stop`, all pass |
| Boot with optional adapters absent | pass — `status healthy`, 10 machine metrics, `projects=0`, no crash |
| Runtime dogfood | pass — all five views render; refresh recovers to `live`; samples advance with navigation count 1 |
| Application restart with the browser open | pass — banner during the outage, new pid, browser returns to `live` with no reload |
| Duplicate runtime / listener check | pass — one owned runtime; three outage/recovery cycles leave timer and listener counts unchanged |
| Long-run degraded soak | pass — 4.3 h with the project source offline: runtime `healthy`, 10/10 metrics live, activity bounded at 13 events |
| Secret scan across every endpoint | pass — no credential words, bearer values, authorization headers, environment dump, or opaque tokens |
| Console/page errors on a clean load | pass — zero failing requests; a connection reset appears only during a deliberate mid-session restart |
| `git diff --check` and complete diff review | pass |

### Alpha exit criteria

All sixteen accepted verification items now have direct evidence. Item 6 (real
Astral/repository state) was proven in S2 against Astral Bridge 0.31.0 and is
re-proven here against a controlled fixture for the degraded cases.

## Known limitations carried forward

- **Astral exposes no commit history.** `astral_resume` reports the current HEAD, but neither `standard` nor `full` tool mode offers a `git log` equivalent, and reading `.git` directly is blocked by Astral's own `blockedGlobs` — correctly. "Recent commits" is therefore absent from the contract rather than faked. The smallest exact capability gap to close in Astral is a read-only bounded `git_log`-style tool; Braniac must not grow its own Git execution path to fill it. Recorded in `docs/decisions/ADR-0002-astral-integration-boundary.md`.
- Ahead/behind is reported only when the porcelain header carries it, which requires a configured upstream.
- A repository with no Astral recovery checkpoint reports no specification or slice. That is accurate — Braniac deliberately does not parse other repositories' pointer files.
- Reading a workspace makes it Astral's selected workspace, so `selected` is taken from the runtime's default root instead; Braniac's own reads must not define the answer it reports.
- Cognee, Tokscale, and the model router are reported as `disabled`; their adapter boundaries exist but have no implementation.
- Piping the stdout of `scripts/start.ps1` does not observe end-of-output until Braniac stops, because Windows hands inheritable handles down to the detached runtime. Interactive use and `npm start` are unaffected; this is documented in `scripts/lib/invoke-braniac.ps1` and `scripts/braniac.mjs`.
- GPU telemetry depends on `nvidia-smi`; it degrades to unavailable rather than being approximated.

## Next slice — AWAITING OWNER DIRECTION

`BR-000A` is closed: every accepted verification item in
`docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md` now has direct evidence, and the
specification's completion definition is satisfied — the owner can start Braniac
locally, open one dashboard, and see truthful live machine and project state with
clear health and freshness, while optional integrations fail gracefully.

No further slice is authorized. The accepted specification names two directions
for what comes after the alpha, neither of which is in scope until the owner
accepts a specification or amendment for it:

- **remote access** — the alpha is required only to be *structurally ready* for
  later Cloudflare remote access, which it is: the runtime binds loopback by
  default, exposes no mutating endpoint, and keeps its credential handling in the
  environment rather than in configuration. Actually implementing a relay,
  remote transport, authentication architecture, or any write/control surface is
  outside BR-000A.
- **frontend refinement** — explicitly deferred by the accepted scope, which
  requires no visual perfection.

Cognee, Tokscale, Context Vault, the model router, and any cross-repository
command surface remain separate later integrations. Do not begin any of them, or
any remote-control work, without accepted authority naming the slice.

### Residuals carried into whatever comes next

| Item | Classification |
| --- | --- |
| Astral exposes no commit history, so "recent commits" is absent from the contract | accepted residual — external capability gap, recorded in `docs/decisions/ADR-0002-astral-integration-boundary.md` |
| Ahead/behind requires a configured upstream to be reported | accepted residual — inherent to the porcelain source |
| A repository with no Astral recovery checkpoint reports no specification or slice | accepted residual — Braniac does not parse other repositories' pointer files by design |
| Settings is read-only; a misconfigured endpoint is diagnosed but must be corrected in `config/local.json` | accepted residual — the alpha scope excludes a preferences system |
| Piping `scripts/start.ps1` stdout does not observe end-of-output until Braniac stops | accepted residual — Windows handle inheritance; `npm start` is unaffected and documented |
| Cognee, Tokscale, model router report `disabled` | deferred with authority — later integrations |

### Prior gate — S2 readiness, confirmed in the S1R run

| Condition | State |
| --- | --- |
| working tree clean | yes |
| typecheck green | yes |
| lint green | yes |
| tests green | yes |
| build green | yes |
| browser smoke green | yes |
| runtime healthy | yes |
| SSE healthy | yes |
| doctor healthy | yes |
| no active S1 regression | yes |
| pointer names S2 | yes |


## BR-001 bootstrap

| Item | Value |
| --- | --- |
| Accepted specification | `docs/specs/BR-001_ASTRAL_MULTI_REPOSITORY_REGISTRY.md` |
| Baseline SHA | `241e44483b01d15c1365e290f313703333db341b` |
| Branch | `feature/br-001-astral-multirepo-registry` |
| Worktree | `D:\Documents\Braniac` — branched in place; the accepted workflow does not call for a second worktree, and one writer avoids ambiguity |
| Active writer | one |
| Authorized work | `BR-001-S1` only |
| BR-000A closure branch | `feature/br-000-private-alpha` @ `241e444` — frozen and pushed; not repurposed |

### BR-001-S1 — Registry source and project selector

1. `RegistrySource` with an interim configuration-backed provider, explicitly
   non-authoritative and replaceable by Context Vault;
2. reconcile registered projects against Astral's reachable roots so a
   registered-but-unreachable project is listed and labelled, not omitted;
3. a project selector on Projects, persisted client-side, carrying exact target
   identity and implying no write;
4. prove the Astral-offline path still lists registered projects.


## Completed: BR-001-S1 — Registry source and project selector

Braniac now knows which projects exist independently of what any one runtime can
currently reach.

### Delivered

- `RegistrySource` — a named, replaceable provider of known projects, with an
  interim configuration-backed implementation that reports
  `authoritative: false`. Swapping in Context Vault later means implementing
  another source and changing which one is wired in; nothing downstream changes.
- **Reconciliation** above the adapter, so the adapter stays "what a source can
  read" and the registry stays "what we know exists". A registered project no
  source can read is listed as `registered` / unreachable with every live field
  null — not dropped, and not fabricated.
- **Provenance** on every project: `registered`, `discovered`, or `both`, plus
  `reachable` kept separate from Git state, because a repository can be perfectly
  healthy and simply out of reach.
- **Project selector** on Projects — a native select, persisted per browser,
  which focuses the list and carries the exact target identity. It grants
  nothing: selection is a view concern, and the detail panel says so.
- Registry labels override directory basenames; identity remains a hash of the
  normalized root, so labels never become keys.

### Live evidence

The registry was configured with the two real repositories and exercised against
both a reachable and an unreachable source.

| Source state | Braniac | Astral Bridge |
| --- | --- | --- |
| Astral unreachable | `registered` / unreachable / `offline`, branch `—` | `registered` / unreachable / `offline`, branch `—` |
| Astral reachable | `both` / reachable / `live`, `feature/br-001-astral-multirepo-registry` @ `8008fd8`, dirty 15 | `both` / reachable / `live`, `feature/ab-002-chatgpt-control-surface` @ `c04e56a`, dirty 4, slice `AB-002.3 → AB-002.8` |

Project identity was stable across both states and matches the ids observed in
BR-000A-S2 (`prj_47559d093a846f92`, `prj_0cbf7d870d7402b8`), confirming identity
does not depend on the source. Machine telemetry stayed 10/10 live throughout,
and the runtime stayed `healthy` in both states.

### Verification (BR-001-S1)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass — 241 tests, 14 files (was 223) |
| `npm run build` | pass |
| `npx playwright test` | pass — 58 passed, 2 skipped (mobile-only tests skipped in the desktop project) |
| Registry reconciliation | pass — 14 unit tests covering provenance, identity, duplicate roots, isolation, and a throwing source |
| Registry through the API | pass — 4 integration tests including source-offline listing and per-project isolation |
| Selector in a real browser | pass — focuses the list, survives reload, shows target identity, exposes no mutating control |
| Registered-but-unreachable in a browser | pass — listed, labelled, branch renders `—` |
| BR-000A regression | pass — every prior test and degraded path still passes |

### Residual

The interim registry is local configuration and is labelled non-authoritative in
both the contract and the UI. Context Vault remains a later phase; BR-001-S1 does
not depend on it.

## Completed: BR-001-S2 — Repository shapes, credential binding, and closure

### Astral credential binding (repaired)

The adapter was offline because the token had **no durable source on this
machine**: absent from the Process, User, and Machine environment scopes, and
Astral deliberately never persists one, so the live runtime's credential existed
only inside a launcher environment that had already exited.

The lifecycle now reads the token from a protected file *outside* the working
tree and injects it into the runtime's own environment for that process alone.

| Property | Result |
| --- | --- |
| Path in configuration | yes — untracked local config |
| Value in configuration, Git, API, UI, logs, or command line | **never** |
| Value as a persistent environment variable | **never** |
| Token file inside the repository | refused outright, not trusted to `.gitignore` |
| `doctor` reporting | status and reason only |

Acceptance (§7), all passing: unauthenticated Astral request rejected (401);
authenticated health 200; Braniac holds the binding; `/api/config` exposes a
boolean only; and the token appears in **none** of `/api/state`,
`/api/projects`, `/api/config`, `/api/health`, `/api/system`, the log file, or
`config/local.json`. Both repositories moved `registered`/unreachable →
`both`/reachable/live with **unchanged project ids**.

### Adapter versus repository wording (§8)

"Astral Bridge offline" and "Astral Bridge disconnected" described two different
layers in nearly identical words, and "Braniac disconnected" read as though the
runtime itself had dropped. Attention now distinguishes them:

```text
Astral Bridge adapter offline      (the adapter)
Alpha repository unreachable       (a repository)
```

Both truthful states are still reported independently; only the wording changed.

### Remaining repository shapes

| Shape | Reported |
| --- | --- |
| No Git repository | branch, HEAD, dirty, changed files all unavailable — **not** "clean" |
| No current pointer | specification, slice, step, next action all unavailable |
| Detached HEAD | `detached: true` with the exact HEAD and **no invented branch** |
| No upstream | upstream, ahead, behind all unavailable — **never** `0 / 0` |

Two defects were found and fixed while proving these:

1. **A directory with no Git reported `dirty: false`** — "clean" — because a
   change summary saying `changed: false` was treated as evidence. Cleanliness
   now requires positive evidence: without porcelain only an explicit
   `changed: true` is trusted, and anything else is unknown.
2. **A detached HEAD had nowhere to be reported.** `GitState` now carries
   `detached` explicitly, because "no branch" and "branch unknown" are
   different facts.

### Two-repository isolation exit gate (real repositories)

| Field | Braniac | Astral Bridge |
| --- | --- | --- |
| projectId | `prj_47559d093a846f92` | `prj_0cbf7d870d7402b8` |
| root / worktree | `D:\Documents\Braniac` | `D:\Documents\Codex\Astral-Bridge` |
| branch | `feature/br-001-astral-multirepo-registry` | `feature/ab-002-chatgpt-control-surface` |
| HEAD | `c5d2c75…` | `c04e56a…` |
| dirty | 16 files | 4 files |
| upstream | `origin/feature/br-001-…` | `origin/feature/ab-002-…` |
| slice | none recorded | `AB-002.3 → AB-002.8` |
| provenance / reachable / freshness | `both` / true / `live` | `both` / true / `live` |

No shared distinguishing value; every id a `prj_` root hash; `POST` rejected
`405` on every route — no write path exists.

### Verification (BR-001-S2)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm test` | pass — 250 tests, 15 files (was 241) |
| `npm run build` | pass |
| `npx playwright test` | pass — 62 passed, 2 skipped (mobile-only in the desktop project) |
| `npm run doctor` | pass — 0 failures, 0 warnings |
| Astral authenticated path | pass |
| Astral offline / registered-unreachable | pass |
| Repository shapes (no Git, no pointer, detached, no upstream) | pass |
| Per-repository failure isolation | pass |
| Stale labelling | pass |
| Selector reload persistence | pass |
| Two-repository isolation | pass |
| Secret safety | pass — token absent from every surface |
| BR-000A regression | pass |

## BR-001 closure

| Item | State |
| --- | --- |
| BR-001-S1 | COMPLETE |
| BR-001-S2 | COMPLETE |
| BR-001 | **COMPLETE** |
| Exit gate | met with two real repositories |
| Remaining BR-001 blockers | **none** |

The branch is frozen at closure. Do not begin BR-002.

## BR-000B — bootstrapped, implementation BLOCKED

The owner authorized the BR-000B scope. The specification is recorded at
`docs/specs/BR-000B_COGNEE_POWER_MODES.md` and this branch was created from the
BR-001 closure tip. **No product code was written**, because the behaviour the
specification defines has no substrate on this machine.

### Blocking precondition, captured read-only

| Probe | Result |
| --- | --- |
| Ollama `/api/tags` | **0 models installed** |
| Ollama `/api/ps` | **0 models loaded** |
| `llama*` processes | none running |
| Cognee `service-state.json` | `state: "failed"`, `server_pid: 0` |
| Cognee recorded error | `Ollama is unavailable or model 'qwen2.5:3b-instruct' is missing` |
| Cognee server `127.0.0.1:8011` | not listening |
| `Cognee Local Memory Health` task | Running, ~5 min, `-Repair -ForceDeepHealth` |
| `Cognee Local Memory Server` task | Ready, logon trigger |

Cognee declares `qwen2.5:3b-instruct` via Ollama in `server.env` and
`config.json`. That model is absent, so Cognee has been failing its own repair
loop every five minutes.

AUTO wakes *the required model* — there is none. ON keeps it warm — there is
none. OFF releases Cognee-owned model usage — Cognee consumes none, it is
already down. The accepted real-machine verification steps are therefore
unperformable, and this specification does not permit substituting fixtures for
them. The shared-Ollama safety analysis also has no subject, since no model is
loaded by anyone.

Installing the model is a different task — repairing Cognee rather than
orchestrating its power — and mutates the machine beyond the authorized scope.

### Owner decision required

1. Provision `qwen2.5:3b-instruct` (~2 GB) and authorize implementation; or
2. change the declared model and re-point Cognee's configuration; or
3. defer BR-000B.

## Next action

None. Await the owner decision above. Do not begin BR-000B product code, BR-002,
or full BR-007 Cognee integration.

## Remote baseline

| Item | Value |
| --- | --- |
| Remote | `origin` → `https://github.com/invicta-ctrl/Braniac.git` |
| Branch | `feature/br-000-private-alpha` — **published** |
| Upstream | `origin/feature/br-000-private-alpha`, tracking configured |
| Push | first non-force push, owner-authorized; branch created, nothing overwritten |
| `main` | untouched at `fd46e41afad22efb50da020b8f69fa8729a0f6fc` |
| Integration to `main` | not performed, not authorized |

The BR-000A closure history is remotely durable and recoverable from a fresh
clone of this branch. Parity was verified against a direct `ls-remote` query
rather than the push command's own output.

## BR-000A closure state

| Item | State |
| --- | --- |
| BR-000A | **COMPLETE** |
| BR-000A-S3 | **COMPLETE** |
| Accepted verification items with direct evidence | 16 of 16 |
| Degraded paths | closed and proven in a real browser |
| Private alpha | **safe to dogfood** |
| Remaining BR-000A blockers | **none** |
| Unknown/concurrent work discarded | none |

Everything the accepted specification requires of the alpha is delivered:
Overview, Projects, Machine, Activity, and Settings; the real system adapter;
the Astral adapter with multi-repository state; centralized attention;
a bounded activity stream; SSE live updates; and the Windows-first lifecycle.

## Next action

None authorized. `BR-000A` is closed and pushed. The roadmap candidate for the
next phase is `BR-001 — Astral Integration + Multi-Repository Registry`, whose
proposed specification is `docs/specs/BR-001_ASTRAL_MULTI_REPOSITORY_REGISTRY.md`.
That specification is **PROPOSED, not accepted**: no BR-001 product
implementation is authorized until the owner accepts it.

## Handoff note

Optional adapter unavailability is a degraded state, not a project-wide blocker.
Preserve the working baseline: the alpha is verified, runnable, and remotely
durable, and no later work may leave it unable to start.
