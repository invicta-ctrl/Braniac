# ADR-0002 — Astral Bridge integration boundary

**Status:** Accepted
**Date:** 2026-08-26
**Slice:** BR-000A-S2 — Astral + Multi-Repository Real State

## Context

BR-000 requires Braniac to show real repository/workspace state without
becoming a second Git or process-control implementation. Astral Bridge is the
accepted deterministic authority for local repository and workspace operations,
so the question was not *whether* to integrate but *through which surface*, and
what to do about the parts of the picture it does not expose.

Verified against the installed runtime (Astral Bridge 0.31.0, repository-native
HTTP) rather than assumed.

## Decisions

### 1. MCP over local HTTP, spoken directly

Astral's supported external surface is MCP over stdio or authenticated local
HTTP. Braniac uses the HTTP transport and implements the three JSON-RPC calls
it needs — `initialize`, `tools/list`, `tools/call` — in
`src/server/adapters/astral/client.ts`.

Rejected alternatives:

- **The MCP SDK.** It would be the first runtime dependency in a project that
  currently ships zero, to save roughly a hundred lines of JSON-RPC.
- **stdio transport.** It would make Braniac spawn and own an Astral process.
  Braniac observes the environment; it does not run it.
- **Importing Astral source modules by path.** That would couple Braniac to
  another repository's internals and break the boundary this ADR exists to
  protect.

### 2. Read-only, enforced by construction

The adapter calls exactly three tools: `open_workspace`, `astral_resume`, and
`show_changes`. No write, staging, commit, push, branch, managed-process, or
handoff tool is reachable from Braniac's code, and an integration test asserts
the exact call set so a future change cannot widen it quietly.

The UI has no mutating control either, and none is stubbed as a disabled
placeholder.

### 3. Workspace discovery from `allowedRoots`

`/healthz` reports the runtime's configured `allowedRoots`, which is the
complete registry. `list_workspaces` only reports workspaces already opened in
the current session, so it under-reports and is not used for discovery.

The list is bounded by `astral.maxProjects` so a large registry cannot flood the
state envelope.

### 4. Identity is a hash of the root, never the name

`projectId` is `prj_` plus a truncated SHA-256 of the normalized absolute root.
Two worktrees of one repository, or two unrelated repositories both called
`api`, must never share state. Hashing also keeps path detail out of the
identifier, so it stays safe to expose if Braniac is later reached remotely.

### 5. `selected` means the runtime's default root

Opening a workspace makes it Astral's *selected* workspace, so deriving
"selected" from a sweep would mean Braniac's own reads defined the answer it
reported. `selected` is therefore taken from `healthz.defaultRoot`, which our
reads do not perturb.

### 6. Current work comes from the source, not from parsing pointers

`astral_resume` reports the active specification, slice, step, next action, and
recovery state. Braniac reports those verbatim or reports null. It deliberately
does not read and parse other repositories' `.codex/CURRENT.md` files: that
would couple Braniac to each repository's markdown conventions and invent
structure the deterministic source did not assert.

Consequence: a repository with no recovery checkpoint shows no slice. That is
accurate, not a gap to paper over.

### 7. Own cadence, own timer, no blocking

Astral gets one timer at `astral.refreshIntervalMs` (default 15s), separate
from the 2s machine loop. Sweeps are guarded by an in-flight flag so a slow
Astral cannot stack them, and the timer is not armed at all when the adapter is
disabled. An integration test asserts machine sampling keeps its cadence while
Astral answers slowly.

### 8. Optional for runtime health

The Astral adapter is `required: false`. Braniac must stay `healthy` and fully
usable for machine telemetry when Astral is absent, so an enabled-but-offline
project source raises a **warning**, never a critical item, and never degrades
the runtime's own status.

### 9. Outage keeps rows and marks them offline

A total outage retains the last known projects and marks them `offline` with
`offline` freshness. Dropping the rows would read as "no repositories exist",
which is a different and false statement. Cached values are never labelled live.

## Known capability gap

Astral 0.31.0 exposes **no commit history** through its read tools in either
`standard` or `full` tool mode. `astral_resume` provides the current HEAD, but
there is no `git log` equivalent, so "recent commits" is not implemented and is
absent from the contract rather than faked.

This was verified by enumerating the tool surface in both modes:

- `standard` (17 actions) — `open_workspace`, `astral_resume`, `show_changes`,
  `astral_info`, `read`, `tree`, `search`, `inspect_workspace`, and others;
- `full` (25 tools) — additionally `git_status`, `git_diff`,
  `workspace_snapshot`, `list_workspaces`, `codex_context`.

Neither `git_status` nor `git_diff` returns commit metadata. Reading `.git`
directly is blocked by Astral's own `blockedGlobs`, correctly, and Braniac must
not bypass it.

If commit history becomes required, the smallest exact capability gap to close
in Astral is a read-only `git_log`-style tool returning bounded commit
metadata. Braniac must not grow its own Git execution path to fill it.

## Consequences

- Braniac works against Astral in its default `standard` tool mode; `full` is
  not required.
- An authenticated Astral is supported through `astral.tokenEnvVar`; no
  credential is ever written to tracked configuration.
- Adding a second project source later means another adapter producing the same
  `ProjectState` contract, not a change to the aggregator, API, or UI.
