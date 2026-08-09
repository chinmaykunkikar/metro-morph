# ADR-012: Beck quality comes from a Nöllenburg-Wolff MIP layout stage

Status: accepted (grilling session, 2026-08-10)

## Context

ADR-011 sets octilinear with Beck discipline as the default style. The
recommendation was to re-aim the existing octi chain (straightened input, ILP
mode, scored rolls, corner rounding) and escalate only on plateau. The
decision goes directly to the ceiling: implement the Nöllenburg-Wolff
mixed-integer formulation, the method whose published output is closest to
hand-drawn quality.

## Decision

The pipeline gains a MIP layout stage implementing the Nöllenburg-Wolff
model: hard constraints for octilinearity, topology preservation, and minimum
edge length; soft costs for bends, relative-position violations, and edge
length uniformity, minimized as a weighted sum.

## Consequences

- A solver dependency enters the pipeline. HiGHS (open source, pip
  installable) is the default choice; the model code stays solver-agnostic
  where cheap.
- Accepted risk, stated plainly: MIP runtime explodes with network size.
  Delhi (243 stations) and Mumbai (185 plus shared corridors) may be
  intractable at full fidelity. The published speedups (candidate position
  restriction, sector constraints, the Oke-Siddiqui relaxations) are part of
  the work, not optional extras.
- The octi chain is not deleted: it remains the fallback candidate generator,
  and the scoring gate ranks MIP output against it per city (ADR-002), so a
  timeout never blocks a plate (ADR-007 spirit: the factory does not stall).
- The straightened placer's output remains useful as the MIP's input
  positions, since the relative-position soft constraints are measured
  against input geometry.
