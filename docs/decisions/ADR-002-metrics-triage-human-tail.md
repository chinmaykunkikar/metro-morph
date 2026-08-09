# ADR-002: Metrics triage the plates, the designer judges the tail

Status: accepted (grilling session, 2026-08-09)

## Context

ADR-001 makes aesthetic failure the primary failure class. The gate must
judge "ugly or not" for hundreds of plates. Published evidence (Wu et al.,
CGF 2020) shows no correlation between computed layout measures and human
taste ratings. A pure metric gate would therefore ship ugly plates. A pure
human gate would not scale.

## Decision

A two-stage gate. A computed triage score ranks every candidate layout:
bend count, angular resolution at interchanges, pitch uniformity, balance,
displacement from geography. Plates above the ship threshold ship. Plates
below it, or near it, enter a review queue for the designer's eye. The
designer is the final authority on taste.

## Consequences

- score.py is a core deliverable, not tooling. It needs its own tests.
- The ship threshold needs calibration against plates the designer has
  already judged. Early cities become the calibration set.
- The review queue is a first-class artefact of the factory: a list of
  cities, scores, and reasons.
- Vision-model judging stays available as a later second-line filter. It is
  not part of the gate now.
