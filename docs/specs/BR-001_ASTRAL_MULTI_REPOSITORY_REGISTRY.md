# BR-001 — Astral Integration + Multi-Repository Registry

**Status:** ACCEPTED
**Proposed:** 2026-08-27
**Accepted:** 2026-08-27 (owner authorization)
**Project:** Braniac
**Target repository:** `https://github.com/invicta-ctrl/Braniac`
**Primary local root:** `D:\Documents\Braniac`
**Baseline:** `241e44483b01d15c1365e290f313703333db341b` — the pushed BR-000A closure tip of `feature/br-000-private-alpha` (product closure landed at `c02e992`; the remainder is closure documentation)

> Accepted by the owner on 2026-08-27. Implementation is authorized for the
> first slice named below and no further; later slices require the pointer to
> name them.

## Relationship to BR-000A

BR-000A already delivered a working Astral adapter and real multi-repository
state. That is deliberate: the alpha needed truthful project data to be useful
at all. This specification therefore does **not** restart that work — it
promotes it from "an adapter that reads whatever roots Astral happens to allow"
to "a registry Braniac can reason about, navigate, and later target commands
against".

Already delivered by BR-000A and to be preserved, not rebuilt:

- the MCP-over-local-HTTP Astral client (`src/server/adapters/astral/`);
- `RepositoryRef`, `GitState`, `ProjectCurrent`, `ProjectState` contracts;
- root-hash project identity with proven cross-repository isolation;
- adapter health, source, and freshness attribution;
- the Projects view, its read-only detail panel, and the Activity view;
- the degraded-path matrix and its browser coverage.

## Objective

Connect Braniac to Astral through a bounded adapter and introduce
repository-agnostic project registration and navigation, without duplicating
repository authority.

Concretely, close the gap between "Braniac shows the repositories Astral is
configured for" and "Braniac has a registry of the owner's projects that it can
present, select between, and later target commands at".

## Live value

The owner can use Braniac during normal development to see what each project is
doing without opening terminals.

## Scope

### In scope

1. **Repository registry.** A normalized set of known projects with stable
   identity, independent of which roots one Astral runtime currently allows.
2. **Project selector.** A way to choose an active project in the UI, with the
   selection surviving reload and never implying a write target.
3. **Active repository/worktree.** Explicit representation of which
   repository *and which worktree* a project refers to.
4. **Registry reconciliation.** Merge registered projects with what Astral can
   actually reach, so a registered-but-unreachable project is visible and
   labelled rather than silently missing.
5. **Explicit project targeting for future commands.** The contract carries an
   exact target identity so a later phase can act on one project. BR-001 adds
   the identity, not the commands.
6. **Degraded-path completeness** for the repository shapes BR-000A never
   encountered (no Git, no pointer, detached HEAD, no upstream).

### Out of scope

Not authorized by this specification: BR-002 State Aggregator migration,
BR-003 persistent service, BR-004 machine/process telemetry expansion,
BR-005 Tokscale, BR-006 Context Vault UI, BR-007 Cognee, BR-008 Attention
Center expansion, BR-009 Cloudflare remote access, BR-010 remote control,
`main` integration, public release, production deployment, and any repository
write or command execution.

## Architecture

Define the smallest interfaces necessary. Extend existing contracts rather than
introducing parallel ones.

```text
registry source (config → later Context Vault)
        ↓
  project registry ── reconciled with ── Astral adapter
        ↓
   ProjectState[]  (existing contract, extended)
        ↓
  aggregator → REST + SSE → Projects view + selector
```

Required interfaces:

- **`RepositoryRef`** — extend the existing contract with worktree identity.
  Identity remains a hash of the normalized absolute root; display name is
  never a key.
- **`ProjectState`** — extend with registry provenance (registered, discovered,
  or both) and reachability, distinct from Git state.
- **`RegistrySource`** — a named, replaceable provider of known projects.
- **Adapter health, freshness, and source attribution** — reuse the existing
  `AdapterHealth` and `SourceMetadata`; do not introduce a second health model.
- **Project selector state** — client-side selection keyed by `projectId`.

Do not implement the full BR-002 State Aggregator. The existing aggregator is
sufficient and must remain the single sampling owner.

## Repository registry authority

Braniac must not become a second source of truth for repository governance.

Intended authority order once available:

1. **Context Vault registry** — authoritative project list;
2. **Astral-accessible repository reconciliation** — what is actually reachable
   now.

**BR-001 must degrade gracefully when Context Vault integration does not
exist**, and must not depend on BR-006. Until Context Vault is integrated,
BR-001 may use an interim registry source — a local configuration list
reconciled against Astral's allowed roots.

That interim source is **explicitly non-authoritative and replaceable**. It must
be labelled as such in the contract and in the UI's source attribution, so that
adding Context Vault later is a source swap and not a rewrite. It must never be
presented as governance.

## Safety requirements

Inherited from the accepted cross-repository safety rule and non-negotiable:

- read and reference by default;
- any future write scoped to exactly one selected repository/worktree;
- no implicit all-repository action;
- no ambiguous workspace write;
- no command without exact target identity;
- one writer per worktree unless explicitly authorized otherwise;
- no cross-repository state leakage;
- no arbitrary shell exposure;
- no secret leakage — credentials stay in the environment, never in
  configuration, payloads, logs, or fixtures;
- stale and offline state always labelled; cached data never presented as live.

BR-001 adds no write path. It adds the identity that a future authorized write
path would require.

## Degraded paths

BR-001 must remain usable when:

| Condition | Required behaviour |
| --- | --- |
| Astral offline | registry still lists known projects, each marked unreachable; other views unaffected |
| one repository unavailable | that project degrades alone; others stay live |
| one repository malformed | bounded error state for that project only |
| repository lacks Git | project shown with Git state unavailable, not fabricated |
| repository lacks a `CURRENT` pointer | current slice/task reported as unavailable |
| repository has a detached HEAD | reported as detached; no invented branch name |
| repository is dirty | reported as dirty with a bounded change summary |
| repository has no upstream | ahead/behind reported as unavailable, not zero |
| registered project not reachable by Astral | listed as registered-but-unreachable, not omitted |

A single repository failure must never take down the others.

## Verification requirements

Evidence required before BR-001 can be called complete:

1. typecheck passes;
2. lint passes;
3. unit tests pass, including registry reconciliation and identity isolation;
4. integration tests pass, including Astral offline, per-repository failure,
   and stale labelling;
5. production build passes;
6. browser verification of the Projects surface and the project selector;
7. Astral offline path verified in a real browser;
8. repository disconnected path verified;
9. two-repository isolation verified with real repositories;
10. stale state labelling verified;
11. no secret exposure in any endpoint, log, fixture, or committed file;
12. full BR-000A regression — every existing test and degraded path still passes;
13. complete diff reviewed against this specification.

Deterministic fixtures are required for the failure shapes; the isolation exit
gate requires real repositories.

## Exit gate

At least two distinct repositories displayed correctly with:

- project identity;
- repository and worktree;
- branch;
- HEAD;
- dirty/clean;
- ahead/behind where available;
- current pointer/task where available;
- Astral health;
- disconnected state;
- source and freshness.

…and no cross-project state leakage.

## First slice — AUTHORIZED

The smallest vertical slice that proves the
registry concept end to end:

**BR-001-S1 — Registry source and project selector**

1. introduce `RegistrySource` with the interim configuration-backed provider,
   clearly non-authoritative;
2. reconcile registered projects against Astral's reachable roots, so a
   registered-but-unreachable project is listed and labelled;
3. add the project selector to the Projects view, with selection persisted
   client-side and carrying exact target identity;
4. prove the Astral-offline path still lists registered projects.

The second slice extends to the remaining degraded repository shapes and the
two-repository isolation exit gate.

## Stop conditions

Stop rather than improvise if implementation would require a paid or metered
runtime dependency, weakening a security boundary, a repository write, arbitrary
shell execution, guessing an unverifiable Astral interface, depending on BR-006
Context Vault, or exceeding this specification's scope.

## Acceptance

Accepted by the owner on 2026-08-27.

| Item | Value |
| --- | --- |
| Authorized branch | `feature/br-001-astral-multirepo-registry` |
| Baseline | `241e44483b01d15c1365e290f313703333db341b` (BR-000A closure tip, pushed) |
| Authorized work | `BR-001-S1 — Registry source and project selector` only |
| Later slices | require an updated pointer naming them |
