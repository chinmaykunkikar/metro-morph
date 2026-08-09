# ADR-010: Generation runs locally; CI guards the golden plates

Status: accepted (grilling session, 2026-08-09)

## Context

Plate generation needs Docker, polite Overpass fetching, and the
designer's eye on the review queue. Regression protection needs none of
those. A full CI factory would automate the part that still waits on a
human and complicate the part that must stay simple.

## Decision

Generation runs on the designer's machine through Make. CI runs the
network-free checks on every push: re-render every golden plate and diff
against the stored approval, and run the unit tests for the repair stage
and score.py.

## Consequences

- The CI job needs the loom Docker image or a pinned build of it; image
  drift would fake regressions.
- Golden plate artefacts and the judgment store are tracked files, so CI
  has everything it needs without network access.
- The goodboy server stays available as a later bulk-generation host if
  local generation becomes the bottleneck. Not now.
