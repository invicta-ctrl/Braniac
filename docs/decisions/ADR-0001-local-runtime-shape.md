# ADR-0001 — Local runtime shape for the private alpha

**Status:** Accepted
**Date:** 2026-08-26
**Slice:** BR-000A-S1 — Runnable Local Runtime + Machine Telemetry

## Context

BR-000 requires one local Braniac runtime that serves the frontend, a normalized
API, and a live event stream, with a small dependency surface and no metered
runtime cost. Several structural choices made in this slice will constrain every
later adapter (Astral, Cognee, Tokscale, model router), so they are recorded
here rather than left implicit in the code.

## Decisions

### 1. No HTTP framework

The backend uses `node:http` with a small explicit route table
(`src/server/api/routes.ts`). Braniac's surface is four read-only endpoints plus
static assets; a framework would add dependency and upgrade surface without
removing meaningful work. Revisit if the API grows middleware needs
(authentication, per-route validation, content negotiation).

### 2. Two build outputs, two compilers

- `tsc -p tsconfig.server.json` emits the backend to `dist/node/`.
- `vite build` emits the frontend to `dist/client/`.

The backend is not bundled: it has no runtime dependencies, so bundling would
add a step without a benefit. Both consume `src/shared/`, which is why shared
modules use explicit `.js` import specifiers — required by Node's ESM resolution
and understood by Vite.

### 3. Two sampling tiers, one loop

`StateAggregator` owns exactly two timers for the whole process:

- **fast** (default 2s) — `node:os` only, no process spawn;
- **deep** (default 15s) — one platform probe for commit, disk, processes, GPU.

The deep probe costs roughly 0.5–1s of wall time on Windows because it spawns
PowerShell, which is why it must never run at the fast cadence. Overlapping deep
probes are suppressed rather than queued.

Browsers never trigger sampling. Any number of attached clients share the same
loop, so telemetry cost is independent of how many tabs are open.

### 4. SSE, with a client-side watchdog

Server-to-browser updates use SSE per the accepted specification.
`EventSource` only reports an error when a connection actually closes, so a
network that disappears silently leaves a live-looking but dead stream. The
client therefore runs a watchdog that declares the stream lost after roughly
four missed samples and forces a reconnect. Without it the console would keep
presenting the last frame as live indefinitely.

### 5. Attention thresholds live in one module with hysteresis

All threshold evaluation is in `src/server/state/attention.ts`, reading values
from `ThresholdConfig`. No component or route re-decides what "too high" means.

Thresholds carry a release band (`hysteresisPercent`, default 3 points): the
first live run on the owner's machine sat at ~80% RAM and raised/cleared the
same item roughly every other sample, flooding the activity log. An item now
clears only after the value falls meaningfully below the raise point.

### 6. Process ownership is proven, never guessed

`scripts/braniac.mjs stop` terminates a pid only when ownership is proven,
either by the live `/api/health` response reporting the same pid the runtime
record claims, or by inspecting that exact pid's command line. Nothing is ever
matched by executable name. An alive-but-unverifiable pid is reported and left
running.

The ownership record is written *before* the listener binds, because the health
endpoint starts answering about a second before the first sample completes; a
record written afterwards produced a window where `status` saw a live Braniac
with no owner.

### 7. Redaction happens at the adapter boundary

Process data is reduced to pid, bounded executable name, memory, and CPU seconds
inside `src/server/adapters/system/redact.ts`. Command lines, arguments, owners,
and environment values never enter the normalized contract, so no downstream
consumer has to remember to hide them.

## Consequences

- Adding an adapter means adding a module under `src/server/adapters/` that
  produces normalized contracts; it does not mean touching the HTTP layer.
- Any new threshold belongs in `ThresholdConfig` and `attention.ts`.
- A future transport change (WebSocket, long-poll) is contained to the hub and
  the client stream hook.
- If the backend ever gains runtime dependencies, decision 2 should be revisited.
