# ADR-013: The MIP solves layout only; labels stay editorial

Status: accepted (grilling session, 2026-08-10)

## Context

Nöllenburg-Wolff's combined layout-and-labeling model is the paper's headline
and its runtime cliff. The repo already labels editorially: curated name
lists per city, collision seating in the front end, and the plate's own
label pass.

## Decision

The MIP stage places stations and edges only. Labels remain with the
existing front-end machinery. Combined labeling is the recorded escalation
path if plates get crowded enough that layout must make room for names.

## Consequences

- The model stays roughly half the size, which is the difference between
  tractable and not on mid-size networks.
- The curated label policy (promote, suppress, keep lists) remains the
  designer's editorial surface, untouched by the solver.
- If the escalation ever fires, the model gains label variables; building
  the layout model with clean seams costs nothing now and is noted in the
  implementation plan.
