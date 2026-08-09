# ADR-009: The gate ranks from day one and blocks only after calibration

Status: accepted (grilling session, 2026-08-09)

## Context

ADR-002 gives the gate a ship threshold. No formula knows the designer's
taste before it has seen judgments. Published metric weights encode
research taste, and the survey evidence says metrics and taste do not
correlate.

## Decision

At the start, the gate only ranks candidate layouts and blocks nothing.
Every early plate passes the designer's eye. Each yes or no is stored with
the plate's score vector. When enough judgments exist, the threshold is
set where the recorded yes/no boundary sits, and the gate starts blocking
on its own.

## Consequences

- The judgment store is a small tracked dataset: city, style, score
  vector, verdict, date. score.py reads and appends it.
- The metric weights can be refit from the same store later; a pairwise
  judging session stays available as an upgrade, not a prerequisite.
- "Enough judgments" is decided by evidence: when the fitted boundary
  stops moving as new judgments arrive.
