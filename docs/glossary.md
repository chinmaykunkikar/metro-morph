# Glossary

Terms with one fixed meaning in this repository. Grown during design
sessions; each term is added when a decision first uses it.

- **Plate**: one finished schematic map artefact for one city, in its final
  visual register.
- **Engine**: a placer plus a router. It turns the prepared graph into a
  drawn layout.
- **Placer**: the stage that gives each station node a position. octi is a
  placer today; the natural engine is a second placer.
- **Router**: the stage that draws each edge between two placed nodes.
  Today it draws octilinear chords; the natural engine routes splines.
- **Natural style**: superseded name (ADR-011). The default class's style is
  now octilinear-beck; the curvilinear renderer it named is shelved
  (ADR-014).
- **Beck discipline**: octilinear geometry with bend avoidance ranked above
  everything except topology: long straight runs, corners only where the
  network turns, uniform pitch, rounded corner joins at render (ADR-011).
- **MIP stage**: the Nöllenburg-Wolff mixed-integer layout solver, the
  pipeline's primary octilinear candidate generator (ADR-012), layout only
  (ADR-013).
- **Pitch**: the target distance between two consecutive stations on a
  printed map, per transport mode.
- **Foreshortening**: pulling a long outer branch in toward its junction by
  a homothety, so it does not claim field area its station count does not
  earn.
- **Re-roll**: running a non-deterministic placer again because the last
  layout broke an invariant.
- **Scoring gate**: the computed quality check that ranks candidate layouts
  and blocks bad ones from shipping. Load-bearing per ADR-001.
- **Invariant**: a relationship a reader would notice if broken. Example:
  CSMT stays north of Churchgate.
- **Triage score**: the computed number the scoring gate assigns to one
  candidate layout. High is good.
- **Ship threshold**: the triage score above which a plate ships with no
  human review.
- **Review queue**: the list of plates below or near the ship threshold,
  waiting for the designer's eye.
- **Network class**: a named shape family of transit networks. Each class
  maps to one plate style (ADR-003).
- **Classifier**: the pipeline stage that reads a network graph, computes
  its shape signature, and assigns a network class with a stated reason.
- **Shape signature**: the computed features that describe a network's
  form. Examples: a ring cycle, a dominant corridor, a grid of parallel
  lines.
- **Founding city**: the first city whose plate justified a network class.
  Its plate defines what the class's style must achieve (ADR-004).
- **Golden plate**: an approved layout stored as a regression test. A code
  change that alters a golden plate is a failure until the designer
  approves the new render (ADR-005).
- **Repair**: an automatic change to a city's graph at ingestion: a drop,
  a bridge, a merge, or a synthesized value (ADR-007).
- **Repair manifest**: the per-city record of every repair: what changed,
  where, and by which rule. It travels with the plate (ADR-008).
