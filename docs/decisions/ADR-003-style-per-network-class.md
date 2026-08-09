# ADR-003: Each network class has its own plate style

Status: accepted (grilling session, 2026-08-09)

## Context

The series will hold hundreds of cities. One house style gives coherence
but forces one visual language onto networks with different shapes. Scoring
every style per city gives quality but breaks the series. The decision
falls between them.

## Decision

A curated design system maps network classes to plate styles. Example
mapping, subject to ADR-004: a radial network with a ring gets orthoradial;
a grid network gets ortholinear; other networks get the natural style. The
class rules are design decisions. The designer owns them.

## Consequences

- The pipeline gains a classifier stage: it reads the graph, computes a
  shape signature, and assigns a class. The class selects the style.
- Class assignment must be explainable. The classifier reports why a city
  got its class, and the report lands with the plate in the review queue.
- The scoring gate calibrates one threshold per style, not one global
  threshold.
- A wrong class assignment is an aesthetic failure (ADR-001), so the
  review queue shows the class next to the score.
- The morph runs from geography to the assigned style for each city.
