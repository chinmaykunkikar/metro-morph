# ADR-004: The class system starts with one class and splits on evidence

Status: accepted (grilling session, 2026-08-09)

## Context

ADR-003 maps network classes to plate styles. A taxonomy can be seeded
complete before any plate exists, or it can grow. Classes with zero example
cities are speculation, and early wrong rules would shape many plates.

## Decision

Every city starts in the natural class. A new class is created only when a
specific city's plate argues for a different style. Each new class gets a
founding city and its own ADR that states the rule.

## Consequences

- The classifier starts trivial: it returns "natural" for every network.
  It grows real rules only when classes exist.
- The first candidate arguments are known already: a strong ring suggests
  orthoradial, a strict grid suggests ortholinear. They stay candidates
  until a founding city proves them.
- The review queue is where a city argues: a natural plate that scores low
  for a shape reason is the signal to consider a new class.
