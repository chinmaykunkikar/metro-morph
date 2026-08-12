# TODOs

Design direction locked in the 2026-08-12 design-shotgun session. Sketches, board,
and feedback live in `~/.gstack/projects/metro-morph/designs/morph-showcase-20260812/`.

## 1. Schematic India index page (Mini Metro register)

Replace the listing page with an imaginary schematic transit diagram of India:
octilinear lines connecting Mumbai, Delhi, Bengaluru, Hyderabad, Chennai, Kolkata,
Kochi, Pune. Each city is a station or interchange linking to its page. Mini Metro
vibe: terrain touches (coastline), playful but disciplined.

## 2. Live Service city pages (Transit-app register)

Rebuild the city page around live service while the morph stays the single central
act: line pills, bottom sheet with per-line headways, vehicles riding the lines as
glowing dots ("Realigning geometry, service unaffected"), Mini Metro life layer
with visible passengers and terrain.

Real data: Delhi has official DMRC GTFS (Open Transit Data Delhi, free
registration); Bengaluru has official BMRCL GTFS; Mumbai has no official feed, so
simulate from published per-line headways.

## Parked

- In-carriage strip diagrams direction (liked, deliberately deferred).
- Issued beat on the city page: commented out in `src/scripts/morph.ts` (BEATS);
  restore when the stamp settle earns its place again.
