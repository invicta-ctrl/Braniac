# Braniac Current Work Pointer

**State:** AUTHORIZED_FOR_NEXT_SLICE
**Active specification:** `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md`
**Active slice:** `BR-000A — Private Functional Alpha` (IN PROGRESS — sliced; S1 and S1R closed, later slices outstanding)
**Working branch:** `feature/br-000-private-alpha`
**Baseline main HEAD:** `fd46e41afad22efb50da020b8f69fa8729a0f6fc`
**Current HEAD:** `a5866e5` — `fix(br-000a-s1r): finish attention contract migration and cover bar rendering`
**Working tree:** CLEAN
**Verification:** GREEN
**Next slice:** `BR-000A-S2 — Astral + Multi-Repository Real State`

| Slice | Status |
| --- | --- |
| `BR-000A-S1` — Runnable Local Runtime + Machine Telemetry | COMPLETE |
| `BR-000A-S1R` — Baseline stabilization and closure | COMPLETE |
| `BR-000A-S2` — Astral + Multi-Repository Real State | NOT STARTED |

**Slice commits:** `223ea89` (S1 implementation), `8319ef5` (S1 pointer), `839df6e` (S1 post-review fixes), `15c642f` (S1 pointer update), `a5866e5` (S1R closure)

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

## Known limitations carried forward

- Astral, Cognee, Tokscale, and the model router are reported as `disabled`; their adapter boundaries exist but have no implementation.
- The Projects and standalone Activity views from the specification are not built; the navigation names them as belonging to the next slice, without placeholder functionality.
- Piping the stdout of `scripts/start.ps1` does not observe end-of-output until Braniac stops, because Windows hands inheritable handles down to the detached runtime. Interactive use and `npm start` are unaffected; this is documented in `scripts/lib/invoke-braniac.ps1` and `scripts/braniac.mjs`.
- GPU telemetry depends on `nvidia-smi`; it degrades to unavailable rather than being approximated.

## Next slice — CLEARED TO START

`BR-000A-S2 — Astral + Multi-Repository Real State`

S2 readiness gate, confirmed in the S1R run:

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

`BR-000A` as a whole remains IN PROGRESS: the accepted private-alpha specification still requires Projects, the Activity view, and the Astral/optional adapters.

Integrate the currently available Astral Bridge surface in a read/reference capacity and add real repository/project state (identity, branch, HEAD, dirty state, current pointer where supported), reusing the adapter, freshness, attention, and activity layers established here. Do not weaken Astral authorization, and keep cross-repository access read-only.

## Next action

Read `AGENTS.md`, this pointer, and the active specification; verify the actual Astral Bridge interface rather than assuming one; then implement S2 as a bounded vertical slice with the same verification discipline.

## Handoff note

Optional adapter unavailability is a degraded state, not a project-wide blocker. Preserve the working baseline: BR-000A-S1 is verified and runnable, and no S2 work may leave it unable to start.
