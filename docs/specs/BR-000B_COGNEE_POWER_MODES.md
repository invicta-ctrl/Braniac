# BR-000B — Cognee Power Modes

**Status:** ACCEPTED (scope) — **IMPLEMENTATION BLOCKED** on a machine precondition
**Accepted:** 2026-08-27 (owner authorization)
**Project:** Braniac
**Target repository:** `https://github.com/invicta-ctrl/Braniac`
**Baseline:** `375edca7344fccb2c6c47aede0b61e23a562eae3` — BR-001 closure tip
**Branch:** `feature/br-000b-cognee-power-modes`

> The owner authorized this scope. Implementation has **not** begun, because the
> behaviour it specifies has no substrate on this machine today — see
> *Blocking precondition*. The specification is recorded now so that the work
> can start immediately once that precondition is met, and so the blocker is
> durable rather than living in a chat transcript.

## Objective

Give the owner explicit control over what Cognee costs the machine, through
three power modes, without Braniac becoming a Cognee integration.

This is **power orchestration only**. It is not the roadmap's BR-007 Cognee
integration and implements no semantic-memory UI.

## Blocking precondition

Captured read-only on 2026-08-27 before any change:

| Probe | Result |
| --- | --- |
| Ollama `/api/tags` | **0 models installed** |
| Ollama `/api/ps` | **0 models loaded** |
| `llama-server` / `llama*` processes | none running |
| Cognee `service-state.json` | `state: "failed"`, `server_pid: 0` |
| Cognee recorded error | `Ollama is unavailable or model 'qwen2.5:3b-instruct' is missing` |
| Cognee server (`127.0.0.1:8011`) | not listening |
| `Cognee Local Memory Health` task | Running, ~5 min interval, `-Repair -ForceDeepHealth` |
| `Cognee Local Memory Server` task | Ready, logon trigger |

Cognee declares `LLM_MODEL="qwen2.5:3b-instruct"` in `server.env` and
`config.json`, served through Ollama on `11434`. That model is not present, so
Cognee has been failing its own health repair on a five-minute loop.

**Why this blocks implementation rather than merely complicating it:**

- AUTO's defining behaviour is waking *the required model* on demand. There is
  no model to wake.
- ON's defining behaviour is keeping that model warm. There is nothing to warm.
- OFF's defining behaviour is releasing Cognee-owned avoidable model usage.
  Cognee currently consumes none — it is already down.
- The accepted real-machine verification steps (AUTO 3–8, ON 2–4) are
  unperformable, and this specification does not permit substituting fixtures
  for them.
- The shared-Ollama safety analysis has no subject: with zero models loaded,
  ownership of a loaded model cannot be proven or disproven.

Installing the model would be a materially different task — repairing Cognee,
not orchestrating its power — and would mutate the machine beyond this scope.

## Owner decision required

One of:

1. **Provision the model** (`ollama pull qwen2.5:3b-instruct`, ~2 GB) so Cognee
   can reach a healthy baseline, then authorize BR-000B implementation.
2. **Change the declared model** to one that will be installed, and re-point
   Cognee's `server.env` / `config.json` accordingly.
3. **Defer BR-000B** and leave Cognee failing, or disable its scheduled tasks
   separately.

Until one is chosen, no BR-000B product code should be written.

## Power modes

### AUTO / SLEEP — default

Cognee available; the local model unloaded while idle. A real memory request
wakes the required model, completes, updates `lastUsedAt`, and arms an idle
deadline; the model unloads when it expires.

Initial configurable defaults, not immutable policy:

- model idle timeout ≈ 5 minutes;
- heavy Cognee runtime idle timeout ≈ 15 minutes.

Transitions: `sleeping → waking → ready`; failure: `waking → degraded`.

**Dashboard polling must never wake the model.**

### ON / WARM

Owner explicitly wants low latency. Cognee enabled, model kept warm, health
truthfully reported, resource cost visible. Failure produces degraded/offline —
never a pretence of readiness.

### OFF / GAMING

Cognee disabled by explicit owner intent. Background Cognee work suspended,
Cognee-owned avoidable model usage released, and Cognee supervisors respect OFF.
OFF is a disabled state, not a failure, and persists until the owner changes it.

Everything else keeps running: CPU, RAM, commit, GPU/VRAM, process telemetry,
Braniac health, Astral, Projects, Git state, Attention, Activity, SSE, Settings,
and the Cognee power-state display itself.

## Shared-runtime safety

Ollama is shared infrastructure. Never assume `ollama.exe` is Cognee-owned; it
may serve a model router, other local tooling, or another workflow.

Never, merely because Cognee enters AUTO or OFF:

- kill or disable Ollama globally;
- remove `qwen2.5:3b-instruct`;
- change model-router routing;
- change Ollama startup globally.

Prefer selective model unload / keep-alive control. Before unloading anything,
prove which model Cognee uses, that Cognee initiated it, that no other active
consumer is using it, and that the backend supports a safe selective unload. If
ownership cannot be proven: **do not unload** — show shared/in-use and degrade
safely.

## Architecture

Power orchestration stays out of UI components.

```text
Settings UI → Cognee Power API → Cognee Power Controller
                                   ├── desired mode
                                   ├── derived live runtime state
                                   ├── transition lock
                                   ├── wake / sleep
                                   ├── ownership check
                                   ├── scheduler cooperation
                                   └── bounded activity events
```

```ts
type CogneePowerMode = 'auto' | 'on' | 'off';
type CogneeRuntimeState =
  | 'disabled' | 'sleeping' | 'waking' | 'ready' | 'degraded' | 'offline';
```

Reuse the existing `AdapterHealth`, `SourceMetadata`, and freshness models —
do not introduce a second health model. Reuse an existing Braniac cadence
rather than creating another high-frequency sampling owner.

## Persistence

Persist only the desired mode and safe tunables. Derive runtime truth after
restart; never persist `ready`, `modelLoaded: true`, or "healthy" as if still
true. Fresh install defaults to **AUTO**. Migration on an existing machine must
not unexpectedly start Cognee.

## Wake-on-demand

A real memory operation inspects the desired mode. `OFF` returns disabled with
no wake. `AUTO` + sleeping transitions to waking, starts the minimum required
components, waits a bounded time for readiness, performs the request, updates
`lastUsedAt`, and arms the idle deadline. In-flight suppression is required:
concurrent operations must not launch duplicate model workers. No retry storms,
and no wake per telemetry poll.

## Scheduler cooperation

- **AUTO** — health checks allowed; no unnecessary LLM load; repair only the
  minimum lightweight runtime.
- **ON** — health machinery may repair/wake Cognee; model stays warm.
- **OFF** — health machinery respects the owner-disabled state; no automatic
  revival.

Scheduled tasks must never be permanently deleted. Any configuration change
must capture the exact original state, be reversible, be verified, and have its
rollback proven. If a task cannot be made to respect OFF, report a blocker —
**do not fake OFF**.

## LLM-free dashboard invariant

Machine telemetry, resource thresholds, project state, Astral, repository state,
attention, activity, SSE, Settings, and the Cognee power display must never
depend on Cognee inference. No LLM in telemetry normalization, freshness,
threshold evaluation, SSE production, the project registry, or attention rules.

This is a hard acceptance criterion.

## Failure behaviour

All failures are capability-local. A failed model load degrades Cognee while
Braniac stays healthy. An unavailable Cognee runtime shows offline while the
dashboard stays healthy. A shared model in use elsewhere is never unloaded — it
is reported as shared/in-use. No Cognee failure may crash Braniac.

## Verification

Controller and state, scheduler/lifecycle (with fakes — never mutating real Task
Scheduler state in unit tests), integration proving
`sleeping → request → waking → ready → success → idle → sleeping` and
`off → request → disabled → zero model start`, and browser verification from
Settings.

Real-machine verification is required and is exactly what the blocking
precondition prevents today:

- **AUTO** — no model loaded while idle; one legitimate operation loads the
  expected model; one worker only; unloads after a safely shortened idle
  threshold; Braniac healthy and Astral/project updates continuing throughout.
- **OFF** — health automation respects OFF across at least one normal interval;
  Cognee-owned usage released; shared Ollama and model router intact.
- **ON** — Cognee ready, model warm for the verification window.
- **Rollback** — proven if scheduler configuration was mutated.

Final production-like mode must be **AUTO** unless the owner says otherwise.

## Scope exclusions

Not authorized: BR-002 State Aggregator migration, BR-003 persistent service,
BR-004 telemetry expansion, BR-005 Tokscale, BR-006 Context Vault, BR-007 full
Cognee integration, BR-008 Attention Center expansion, BR-009 Cloudflare remote
access, BR-010 remote control, `main` integration, public release, production
deployment, and arbitrary repository writes.

## Stop conditions

Stop rather than improvise if shared-runtime ownership cannot be proven for a
required destructive action, OFF cannot be made durable without unsafe external
changes, a required Windows privilege is unavailable, rollback is impossible,
the LLM-free invariant would be broken, another repository must be modified, or
security would need weakening.
