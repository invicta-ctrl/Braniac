# Braniac Current Work Pointer

**State:** SLICE_COMPLETE — AUTHORIZED_FOR_NEXT_SLICE
**Active specification:** `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md`
**Active slice:** `BR-000A — Private Functional Alpha` (in progress, sliced)
**Working branch:** `feature/br-000-private-alpha`
**Baseline main HEAD:** `fd46e41afad22efb50da020b8f69fa8729a0f6fc`
**Implementation HEAD:** `839df6e` — `fix(br-000a-s1): composite metric bars and make attention hysteresis two-sided`
**Slice commits:** `223ea89` (implementation), `8319ef5` (pointer), `839df6e` (post-review fixes)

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

## Known limitations carried forward

- Astral, Cognee, Tokscale, and the model router are reported as `disabled`; their adapter boundaries exist but have no implementation.
- The Projects and standalone Activity views from the specification are not built; the navigation names them as belonging to the next slice, without placeholder functionality.
- Piping the stdout of `scripts/start.ps1` does not observe end-of-output until Braniac stops, because Windows hands inheritable handles down to the detached runtime. Interactive use and `npm start` are unaffected; this is documented in `scripts/lib/invoke-braniac.ps1` and `scripts/braniac.mjs`.
- GPU telemetry depends on `nvidia-smi`; it degrades to unavailable rather than being approximated.

## Next slice

`BR-000A-S2 — Astral + Multi-Repository Real State`

Integrate the currently available Astral Bridge surface in a read/reference capacity and add real repository/project state (identity, branch, HEAD, dirty state, current pointer where supported), reusing the adapter, freshness, attention, and activity layers established here. Do not weaken Astral authorization, and keep cross-repository access read-only.

## Next action

Read `AGENTS.md`, this pointer, and the active specification; verify the actual Astral Bridge interface rather than assuming one; then implement S2 as a bounded vertical slice with the same verification discipline.

## Handoff note

Optional adapter unavailability is a degraded state, not a project-wide blocker. Preserve the working baseline: BR-000A-S1 is verified and runnable, and no S2 work may leave it unable to start.
