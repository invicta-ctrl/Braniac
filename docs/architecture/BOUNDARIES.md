# Braniac Architecture Boundaries

This document records the initial integration boundaries for the private functional alpha. The active specification remains authoritative for scope.

## Responsibility split

| System | Owns | Braniac does |
|---|---|---|
| Repository + project specs | current project truth | reference and summarize |
| Context Vault | global governance/routing | surface authorized governance when an interface exists |
| Cognee | semantic/associative memory | query and display evidence-backed recall |
| Tokscale | token/context/usage telemetry | normalize and visualize usage |
| Astral Bridge | deterministic local repository/process control | consume verified state and later invoke accepted bounded operations |
| Machine/system | CPU/RAM/process reality | sample, normalize, warn |
| Braniac | normalized operational state and UI | aggregate, attribute, display, stream |

## Runtime boundary

The private alpha should use one local Braniac backend as the trusted aggregation boundary.

```text
Astral ---------┐
System ---------┤
Cognee ---------┤
Tokscale -------┼-> adapters -> state aggregator -> API/SSE -> React UI
Model router ---┤
Future sources -┘
```

The frontend must not depend on provider-native response shapes.

## Source and freshness

Normalized data should carry enough metadata to distinguish at least:

- `live`
- `cached`
- `stale`
- `unknown`
- `offline`
- `disabled`

Stale cached data must not visually masquerade as live state.

## Cross-repository boundary

Other repositories are external authoritative systems. The private alpha may read/reference their state through accepted deterministic interfaces, but must not silently mutate them.

Every future write-capable command must identify an exact project/workspace/worktree and preserve existing writer/authorization boundaries.

## Cloud boundary

Local operation is primary. Future Cloudflare Tunnel + Access support should expose the existing local Braniac service through authenticated outbound transport rather than moving machine/repository authority into the cloud.

Cloud unavailability must not break local Braniac.

## Cost boundary

The dashboard and its data path must not call an LLM simply to retrieve, normalize, summarize, refresh, or render operational state. Deterministic local code is the default runtime mechanism.
