# ADR-007: The factory auto-repairs every data defect at the door

Status: accepted (grilling session, 2026-08-09)

## Context

OSM data is a normal input state with defects: orphan nodes, zero-length
edges, duplicate stations, disconnected line fragments, missing names.
Blocking on defects starves a world-scale factory. The recommendation was
to repair junk and block on structural failure; the decision goes further.

## Decision

The factory repairs everything and never blocks a city on data. Mechanical
junk is dropped. Structural gaps are repaired by heuristic: disconnected
fragments of one line join by nearest-distance bridging, unnamed stations
receive synthesized placeholders, and a route with defects still enters
layout.

## Consequences

- The pipeline needs a repair stage with explicit heuristics. Bridging,
  deduplication, and name synthesis are code with tests, not ad-hoc fixes
  inside osm2graph.
- Accepted risk, stated plainly: repaired topology is manufactured
  topology. A bridged gap can invent a connection the city does not have,
  and under ADR-001 the gate judges beauty, not truth. This can ship.
- ADR-008 decides whether repairs are visible (a repair manifest attached
  to the plate) or silent.
- The PRODUCT.md claim "every value on the surface is real" is now
  conditional. The claim needs a rewrite or the repair manifest needs to
  carry the disclosure.
