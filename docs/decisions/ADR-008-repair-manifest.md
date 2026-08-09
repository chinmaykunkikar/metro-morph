# ADR-008: Every repair writes a visible manifest that travels with the plate

Status: accepted (grilling session, 2026-08-09)

## Context

ADR-007 lets the factory repair every data defect and never block. A
repair changes the graph before layout. Without a record, a disputed plate
cannot answer what was real and what was manufactured.

## Decision

Every repair writes one manifest line: what changed, where, and by which
rule. The manifest is a per-city artefact. It travels with the plate into
the review queue and is stored next to the layout JSON.

## Consequences

- The repair stage logs as it repairs. No silent code path may modify the
  graph.
- The review queue shows the manifest next to the score and the class, so
  the designer sees manufactured topology before approving a plate.
- Repeated repairs of one kind across cities are the signal that a
  heuristic lies or OSM has a systematic gap. The manifest makes this
  measurable.
- The PRODUCT.md truth claim survives in amended form: every value on the
  surface is real or is listed in the manifest.
