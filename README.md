# Braniac

Braniac is a local-first AI Mission Control for observing projects, repositories, agents/services, machine health, and AI-development infrastructure through one normalized interface.

## Status

Private bootstrap phase. The active accepted implementation target is the first functional alpha described in `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md`.

The application implementation has not been completed on this scaffold yet; do not treat placeholder directories as working features.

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

- Overview
- Projects
- Machine
- Activity
- Settings
- real system + Astral/repository state
- optional Cognee/Tokscale/model-router health where verifiably available
- SSE live updates
- install/start/stop/doctor lifecycle

See the accepted specification for the exact scope and verification gates.
