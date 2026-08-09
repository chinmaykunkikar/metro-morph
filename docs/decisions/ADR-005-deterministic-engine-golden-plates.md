# ADR-005: The engine is deterministic and golden plates guard regressions

Status: accepted (grilling session, 2026-08-09)

## Context

octi takes no seed. The same input gives a different layout on each run,
and the pipeline re-rolls until the invariants pass. Under ADR-001, an
approved plate that changes on re-run is a live aesthetic risk: a fixed
ugliness can return.

## Decision

Same input, same plate, every run. The natural placer computes with a fixed
iteration order, so it is deterministic by construction. For octi styles,
the run stores the winning layout as an artefact and re-runs reuse the
stored pick instead of rolling again.

Approved plates become golden plates: stored layouts that act as regression
tests. When pipeline code changes, the factory re-renders every golden
plate and diffs the result. A diff is a failure until the designer approves
the change.

## Consequences

- The natural engine must avoid unordered iteration and wall-clock or
  random inputs anywhere in the solve.
- The artefact store grows: per city, the winning layout JSON is a tracked
  file, not a temporary output.
- OSM snapshot pinning (same fetch, same input) is noted as a later phase.
  Without it, determinism holds per snapshot, not across fetches.
- The golden-plate diff needs a tolerance: sub-pixel float noise is not a
  regression. Exact JSON equality is the starting rule; loosen only with
  evidence.
