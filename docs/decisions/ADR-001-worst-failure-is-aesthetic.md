# ADR-001: The worst failure is an ugly map

Status: accepted (grilling session, 2026-08-09)

## Context

The pipeline must scale to many transit systems with no person in the loop.
A failure taxonomy was examined: silent wrong maps, ugly maps, crashes, and
data drift after ship. The product is a portfolio design object. A viewer
gives it eight seconds. The recommendation during the session was "a wrong
map that looks right"; the decision went the other way.

## Decision

Aesthetic failure is the primary failure class. The quality system optimizes
for visual quality first. Correctness checks stay, but they rank second.

## Consequences

- The scoring gate is the load-bearing defense, not an afterthought. It moves
  up in build priority.
- "Ugly" needs an operational definition the gate can compute (ADR-002).
- A layout that is beautiful but carries a small silent data error can ship.
  The project accepts this risk knowingly.
- Loud failures (crashes) stay cheap and acceptable. Drift is handled by
  snapshot pinning at a later phase.
