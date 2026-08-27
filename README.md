# Braniac

Braniac is a local-first AI Mission Control for observing projects, repositories, agents/services, machine health, and AI-development infrastructure through one normalized interface.

## Status

Private functional alpha complete (`BR-000A`, closed by `BR-000A-S3`).

Braniac runs locally and shows live, real state for both the machine and the development environment:

- **Machine** — CPU, physical memory, commit charge, disk, uptime, process summary, and GPU where a source exists;
- **Projects** — every repository the local Astral Bridge runtime can read, with branch, HEAD, upstream, divergence, worktree state, and the current accepted specification/slice;
- **Activity** — a bounded log of real transitions, not sampling ticks.

Every value carries its source and freshness. Optional integrations degrade rather than break the console: with no project source reachable, Braniac stays healthy and every machine view keeps working, while the affected panel reports `offline`, `stale`, or `disabled` and says why. Cognee, Tokscale, and the model router are not implemented; they report `disabled` rather than a status they cannot verify.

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

### Connecting to Astral Bridge

Projects come from a local [Astral Bridge](https://github.com/invicta-ctrl/Astral-Bridge) runtime over its MCP HTTP transport. Braniac reads only — it calls `open_workspace`, `astral_resume`, and `show_changes`, and never a write, staging, commit, push, or process tool.

Point Braniac at the runtime in `config/local.json`:

```json
{ "astral": { "endpoint": "http://127.0.0.1:8787" } }
```

If that runtime requires authentication, set the token in the environment — never in a config file:

```bash
export ASTRAL_BRIDGE_HTTP_TOKEN=...
```

Repositories appear because Astral lists them in its allowed roots; Braniac hard-codes none. With no Astral running, Braniac stays healthy and every machine view keeps working — the project source simply reports `offline`.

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

Shipped so far: all five views, the system and Astral adapters, centralized
attention rules, a bounded activity stream, SSE live updates, and the full local
lifecycle. Cognee, Tokscale, the model router, and Cloudflare remote access
remain for later slices.

See the accepted specification for the exact scope and verification gates, and
the decision records for the structural choices each slice locked in:
`docs/decisions/ADR-0001-local-runtime-shape.md` and
`docs/decisions/ADR-0002-astral-integration-boundary.md`.
