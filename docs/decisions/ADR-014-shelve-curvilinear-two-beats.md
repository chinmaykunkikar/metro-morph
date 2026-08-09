# ADR-014: The curvilinear renderer is shelved; the morph has two beats

Status: accepted (grilling session, 2026-08-10)

## Context

ADR-011 moved the settled style to octilinear. The curvilinear router
(natural.py) is small, tested, and deterministic, and officially curvilinear
networks exist (Karlsruhe). The morph currently settles on the curvilinear
frame.

## Decision

The morph becomes Geographic to Octilinear to Issued. The curvilinear router
stays in the repo as a shelved class option and appears nowhere on the
surface. The straightened placer remains in active service as the MIP's
input stage (ADR-012), independent of the shelved renderer.

## Consequences

- The front end swaps its settled frame to the winning octilinear layout
  once the MIP stage lands; the stamp frame follows the same index.
- run_natural.sh stops being part of any default flow. It stays runnable
  for a future founding city that argues for the curvilinear class
  (ADR-004's mechanism, unchanged).
- No golden plate is invalidated; none was approved.
