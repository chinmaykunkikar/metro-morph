# ADR-011: The default plate style is octilinear with Beck discipline

Status: accepted (grilling session, 2026-08-10)
Supersedes: the curvilinear default style adopted with ADR-004. The class
mechanism of ADR-003 and ADR-004 is unchanged; what changes is the style the
default class maps to.

## Context

The first rendered curvilinear plates were rejected by the designer on sight:
no sharp lines, no angles, all curve, against an envisioning of the London
Underground and New York subway diagrams. Re-read straight, the literature
supports the rejection. The Wu survey calls octolinear the de facto standard;
Roberts' preference study found the public rates octolinear maps most usable,
preferred by far, across countries. Curvilinear's wins (an attractiveness
rating, Paris planning speed) trace to simple trajectories, not curves.

The earlier rejection of octi output is re-diagnosed by Nöllenburg-Wolff's
design rules: it failed R3 (avoid bends) and read as tangles and jogs, not
R1 (octilinearity). The grid was never the problem; the bends were.

## Decision

The default class style is octilinear under Beck discipline: horizontal,
vertical, and 45-degree segments only, bend avoidance ranked above everything
except topology preservation, uniform station pitch, rounded corner joins at
render. Trajectory simplicity is the dominant objective, which is also what
the evidence says made every celebrated map work.

## Consequences

- The engine re-aims rather than restarts: the straightened placer remains as
  octi's input stage, relayout's exact 45-degree routing remains, and
  score.py's bendiness criterion becomes the primary optimization target.
- The fate of the curvilinear renderer is ADR-012.
- The morph beats and the stamp frame move back to octilinear geometry.
- "Natural" stops being a style name in the UI. The default class keeps its
  slot in the classifier; its style is octilinear-beck.
