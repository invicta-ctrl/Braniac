# Local Development and Lifecycle Contract

This file defines the lifecycle contract the private alpha implementation must satisfy. The concrete commands implemented for `BR-000A-S1` are recorded at the end.

## Intended owner workflow

```text
fresh clone
  -> install/bootstrap
  -> doctor
  -> start
  -> open local Braniac
  -> live monitoring
  -> stop/restart safely
```

## Required lifecycle surfaces

The implementation must provide Windows-first equivalents for:

- `install-local` — dependency/bootstrap setup, idempotent or safely repeatable;
- `start` — start exactly one intended Braniac runtime;
- `stop` — stop only the Braniac runtime it owns;
- `doctor` — inspect dependencies/config/ports/adapters without destructive repair;
- health/status — report whether Braniac is actually usable.

PowerShell wrappers under `scripts/` are preferred for the owner machine. Cross-platform package scripts may sit underneath them when practical.

## Safety

- bind to `127.0.0.1` by default;
- never require an API key for normal Braniac runtime;
- never print secrets during doctor/startup;
- do not kill unrelated Node/Python/process instances by broad executable name;
- use ownership/PID/state evidence for process lifecycle;
- fail clearly on port conflicts rather than terminating unknown listeners;
- keep runtime logs and local state outside Git-tracked paths.

## Public-install future

The eventual public installer should wrap the same verified lifecycle rather than create a second installation path. Avoid owner-only assumptions in core code; keep local owner configuration uncommitted.

## Implemented commands (BR-000A-S1)

One implementation, `scripts/braniac.mjs`, backs both surfaces. The PowerShell wrappers under `scripts/` delegate to it so the Windows and npm paths cannot drift apart. It is plain Node ESM rather than TypeScript because `doctor` must work before anything is built.

| Contract | npm | PowerShell |
| --- | --- | --- |
| `install-local` | `npm run install-local` | `scripts/install-local.ps1` |
| `start` | `npm start` | `scripts/start.ps1` |
| `stop` | `npm run stop` | `scripts/stop.ps1` |
| health/status | `npm run status` | `scripts/status.ps1` |
| `doctor` | `npm run doctor` | `scripts/doctor.ps1` |

### Behaviour

**install-local** verifies Node >= 20.11, runs `npm install`, copies `config/example.json` to `config/local.json` only when that file is absent, creates `logs/` and `.braniac/`, then builds. Repeatable; it never overwrites an existing local configuration and never deletes anything.

**start** refuses to start a second instance when one is already running, rebuilds automatically if `dist/` is missing, and fails with an explicit message when the port is held by a process Braniac does not own. It never terminates the holder. The process is spawned detached with output appended to `logs/braniac.log`, which is rotated once past 5 MB.

**stop** acts only on the pid in the ownership record, and only after ownership is proven — either `/api/health` reports that same pid, or that exact pid's command line runs the Braniac server entry. An alive but unverifiable pid is reported and left alone. Termination is `SIGTERM`, escalating to `SIGKILL` for that one pid after five seconds.

**doctor** inspects Node, dependencies, build output, configuration validity and bind host, port availability and ownership, the running runtime and its adapters, the platform telemetry source, and the ownership record. It changes nothing and exits non-zero only on hard failures.

### Ownership record

`.braniac/runtime.json` (git-ignored) records `pid`, `host`, `port`, `startedAt`, `repoRoot`, and versions. It is written before the listener binds — the health endpoint answers about a second before the first telemetry sample finishes, so a record written afterwards leaves a window where Braniac is live with no provable owner. It is removed on clean shutdown, and by `stop` once the process is confirmed gone.

`BRANIAC_STATE_DIR` redirects the record so a secondary instance — a browser smoke run, or a debugging copy on another port — cannot overwrite the record describing the real one.
