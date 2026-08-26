# Braniac Current Work Pointer

**State:** AUTHORIZED_FOR_IMPLEMENTATION
**Active specification:** `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md`
**Active slice:** `BR-000A — Private Functional Alpha`
**Working branch:** `feature/br-000-private-alpha`
**Baseline main HEAD:** `fd46e41afad22efb50da020b8f69fa8729a0f6fc`

## Current step

Implement the accepted private functional alpha as one bounded full-stack vertical slice. Prioritize truthful real data, a working local lifecycle, normalized contracts, graceful adapter degradation, SSE live updates, and verified operation over frontend polish.

## Next action

Claude Code should read `AGENTS.md`, this pointer, and the active specification; inspect the current Git state; verify available local integration surfaces rather than guessing them; then implement and verify the accepted alpha without expanding into remote mutation controls, paid runtime dependencies, or Figma work.

## Completion gate

Do not mark this slice complete until the applicable acceptance and verification criteria in `docs/specs/BR-000_PRIVATE_FUNCTIONAL_ALPHA.md` have concrete evidence and the complete diff has been reviewed.

## Handoff note

Optional adapter unavailability is a degraded state, not a project-wide blocker. Preserve the working baseline and continue with the remaining accepted scope.
