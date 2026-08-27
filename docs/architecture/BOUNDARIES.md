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

## State contract compatibility

`src/shared/types/core.ts` defines the normalized TypeScript contract and
`src/shared/state-contract.ts` is its deterministic runtime compatibility
boundary. Contract `1.0.0` remains authoritative for BR-002-S1.

Compatibility policy:

- state, nested runtime health, `/api/health`, REST state, and SSE state frames
  use the same authoritative contract version;
- additive optional fields are compatible when older consumers can ignore them;
- removing, renaming, retyping, or changing field meaning is breaking and
  requires a separately accepted version migration;
- malformed or unsupported frames are rejected locally by the browser while
  last-known-good state remains visible;
- provider-native payloads stop at `src/server/adapters/` and are never part of
  the shared or frontend contract.

Current producer/consumer migration map:

| Contract surface | Producers | Consumers / verification |
|---|---|---|
| `BraniacState`, `RuntimeHealth`, `HealthResponse` | `StateAggregator` | REST routes, SSE hub, frontend stream decoder, API/SSE tests |
| `SourceMetadata` | system and Astral normalization plus registry reconciliation | frontend freshness tags and project/machine views, normalization tests |
| `AdapterHealth` | system adapter, Astral adapter, pending-adapter registry | runtime health derivation, Overview/Projects/Settings, adapter and API tests |
| `CONTRACT_VERSION` | shared contract; copied from runtime health into state and health envelopes | state/health decoder, REST/SSE integration tests, frontend compatibility banner |

The four stable adapter outcomes are `healthy`, `degraded`, `offline`, and
`disabled`. Contract 1.0.0 retains `unconfigured` only as a compatibility
transition for an enabled adapter that has not attempted collection or has no
implementation. It is valid only with `unknown` freshness and does not assert
success or failure.

| Status | Valid freshness |
|---|---|
| `healthy` | `live`, `cached` |
| `degraded` | `live`, `cached`, `stale`, `unknown` |
| `offline` | `offline` |
| `disabled` | `disabled` |
| `unconfigured` (transition) | `unknown` |

BR-002-S2 may introduce a separately versioned event envelope, but it must not
change this state compatibility policy implicitly. Event migration remains
inactive until separately authorized.

## Cross-repository boundary

Other repositories are external authoritative systems. The private alpha may read/reference their state through accepted deterministic interfaces, but must not silently mutate them.

Every future write-capable command must identify an exact project/workspace/worktree and preserve existing writer/authorization boundaries.

## Cloud boundary

Local operation is primary. Future Cloudflare Tunnel + Access support should expose the existing local Braniac service through authenticated outbound transport rather than moving machine/repository authority into the cloud.

Cloud unavailability must not break local Braniac.

## Cost boundary

The dashboard and its data path must not call an LLM simply to retrieve, normalize, summarize, refresh, or render operational state. Deterministic local code is the default runtime mechanism.
