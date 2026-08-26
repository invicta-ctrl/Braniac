# Braniac

Braniac is a local-first AI Mission Control for observing projects, repositories, agents/services, machine health, and AI-development infrastructure through one normalized interface.

## Status

Private alpha, first vertical slice complete: `BR-000A-S1 — Runnable Local Runtime + Machine Telemetry`.

Braniac currently runs locally and shows live, real telemetry for this machine — CPU, physical memory, commit charge, disk, uptime, process summary, and GPU where a source exists — with source and freshness on every value. The Astral, Cognee, Tokscale, and model-router adapter boundaries exist but are not implemented; they report `disabled`/`unconfigured` rather than a status they cannot verify.

The active accepted specification remains `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md`; `.codex/CURRENT.md` records the current slice and the next one.

## Run it locally

```bash
npm run install-local
npm run doctor
npm start
```

Then open <http://127.0.0.1:7410>.

| Command | What it does |
| --- | --- |
| `npm run install-local` | Verifies Node, installs dependencies, creates `config/local.json` from `config/example.json` if absent, builds. Idempotent; never overwrites existing local config. |
| `npm start` | Starts exactly one Braniac runtime, detects port collisions, records process ownership. |
| `npm run stop` | Stops only the Braniac process it owns, verified by pid. |
| `npm run status` | Reports whether Braniac is running and usable. |
| `npm run doctor` | Diagnoses Node, dependencies, build, config, port, runtime, and telemetry source. Never repairs anything. |
| `npm run dev` | Backend plus Vite dev server with hot reload on <http://127.0.0.1:7411>. |

Windows-first PowerShell wrappers for the same lifecycle live in `scripts/` (`install-local.ps1`, `start.ps1`, `stop.ps1`, `status.ps1`, `doctor.ps1`).

Verification: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` (browser smoke; requires a prior `npm run build` and uses the Chrome already installed on the machine).

## Configuration

`config/example.json` is the tracked, secret-free template. Machine-specific settings belong in `config/local.json`, which is not tracked. `BRANIAC_HOST` and `BRANIAC_PORT` override the file.

Braniac binds `127.0.0.1` by default and exposes no mutating endpoint.

## Agent entry points

Development agents must begin with:

1. `AGENTS.md`
2. `.codex/CURRENT.md`
3. the active specification named there

Claude Code also receives a concise entry point through `CLAUDE.md`.

## Product constraints

- local-first core operation;
- zero-metered runtime and no required AI API calls;
- real data with explicit live/stale/offline semantics;
- graceful degradation by adapter;
- read/reference cross-repository access first;
- Cloudflare-ready remote transport later, not a prerequisite for local use;
- private today, structured for public installation later.

## Target alpha surface

The first alpha is intentionally small and functional:

- Overview, Projects, Machine, Activity, Settings
- real system + Astral/repository state
- optional Cognee/Tokscale/model-router health where verifiably available
- SSE live updates
- install/start/stop/doctor lifecycle

Shipped so far (`BR-000A-S1`): Overview, Machine, Settings; the real system
adapter; attention rules; a bounded activity stream; SSE live updates; and the
full local lifecycle. Projects, the standalone Activity view, and the Astral
adapter arrive with `BR-000A-S2`.

See the accepted specification for the exact scope and verification gates, and
`docs/decisions/ADR-0001-local-runtime-shape.md` for the structural choices this
slice locked in.
