# Local Development and Lifecycle Contract

This file defines the lifecycle contract the private alpha implementation must satisfy. Concrete commands may be finalized during implementation and then documented here.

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
