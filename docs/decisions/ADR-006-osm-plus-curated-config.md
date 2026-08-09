# ADR-006: OSM is the single data source, with one small curated config per city

Status: accepted (grilling session, 2026-08-09)

## Context

The current pipeline reads OSM through Overpass with a hand-written config
per city (bbox, line palette, name filters). World scale multiplies the
config by hundreds. GTFS was considered as a service-truth authority; it
would add a second ingestion path and a stop-to-node join problem.

## Decision

OSM stays the single source for geometry and topology. Each city gets one
small config file: bbox, line palette, name filters, optional per-city
notes. The config store is a directory, one file per city, and it is the
only hand-written input the factory accepts.

## Consequences

- The per-city dicts inside fetch_osm.py and osm2graph.py move out of code
  into config files. Code reads config; it does not contain cities.
- Line colors remain curated forever. No machine source knows the printed
  palette. This is accepted, not a debt.
- GTFS is not rejected; it is deferred until a class of cities proves OSM
  unusable (recorded as the trigger condition).
- Broken OSM data is therefore a first-class input state, which forces the
  entry-contract decision (ADR-007).
