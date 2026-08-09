#!/usr/bin/env bash
set -euo pipefail

CITY="${1:-bengaluru}"
GRIDS="${GRIDS:-octilinear orthoradial hexalinear ortholinear}"
MODE="${MODE:-heur}"
IMAGE="${IMAGE:-loom-local}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Grid size and diagonal penalty are per city; the rationale for each value
# lives in the city's notes under config/cities/.
GRID_SIZE="${GRID_SIZE:-$(python3 "$ROOT/pipeline/cityconfig.py" "$CITY" grid_size)}"
DIAG_PEN="${DIAG_PEN:-$(python3 "$ROOT/pipeline/cityconfig.py" "$CITY" diag_pen)}"
OUT="$ROOT/data/out"
GRAPH="$OUT/$CITY-graph.json"

if [[ ! -f "$GRAPH" ]]; then
  echo "missing $GRAPH — run fetch_osm.py and osm2graph.py first" >&2
  exit 1
fi

REPAIRED="$OUT/$CITY-repaired.json"
printf '%-14s ' "repair"
python3 "$ROOT/pipeline/repair.py" "$GRAPH" "$REPAIRED" "$OUT/$CITY-repairs.json" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

# Both frames start from the foreshortened graph, because both had the same problem:
# two branches carrying 25 of 185 stations were claiming half the width. Cutting them
# only in the geographic frame fixed the map you scroll past and left the plate, which
# is the artefact, still mostly empty on the right.
GEO="$OUT/$CITY-geo.json"
printf '%-14s ' "foreshorten"
python3 "$ROOT/pipeline/foreshorten.py" "$CITY" "$REPAIRED" "$GEO" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

SPACED="$OUT/$CITY-spaced.json"
printf '%-14s ' "spacing"
python3 "$ROOT/pipeline/spacing.py" "$GEO" "$SPACED" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

# loom orders lines that share a corridor. topo is deliberately NOT in this chain:
# osm2graph already merges shared corridors into single edges, and topo re-splits
# them at junctions, which destroys the station-to-station correspondence the morph
# depends on (it cost 71 of 254 Mumbai edges).
PREPPED="$OUT/$CITY-prepped.json"
printf '%-14s ' "loom"
if docker run --rm -i "$IMAGE" loom < "$SPACED" > "$PREPPED" 2> "$OUT/$CITY-prep.log" && [[ -s "$PREPPED" ]]; then
  echo "ok   $(python3 -c "
import json,sys
d=json.load(open('$PREPPED'))
n=sum(1 for f in d['features'] if f['geometry']['type']=='Point')
e=sum(1 for f in d['features'] if f['geometry']['type']=='LineString')
print(f'{n} nodes, {e} edges')
")"
  python3 "$ROOT/pipeline/stamp_ids.py" "$PREPPED" | sed 's/^/               /'
  SOURCE="$PREPPED"
else
  echo "FAILED — falling back to unordered graph (see $OUT/$CITY-prep.log)"
  tail -3 "$OUT/$CITY-prep.log" | sed 's/^/                 /'
  SOURCE="$SPACED"
fi

# octi takes no seed and its heuristic is not reproducible, so a layout that breaks
# one of verify.py's invariants is re-rolled rather than shipped. See verify.py.
ATTEMPTS="${ATTEMPTS:-6}"

for grid in $GRIDS; do
  dest="$OUT/$CITY-$grid.json"
  layout="$OUT/$CITY-$grid-layout.json"
  log="$OUT/$CITY-$grid.log"
  printf '%-14s ' "$grid"
  start=$SECONDS
  rolled=0
  while :; do
    rolled=$((rolled + 1))
    if ! docker run --rm -i "$IMAGE" \
         octi -b "$grid" -g "$GRID_SIZE" -m "$MODE" --diag-pen "$DIAG_PEN" \
         < "$SOURCE" > "$dest" 2> "$log"; then
      echo "FAILED (see $log)"
      tail -3 "$log" | sed 's/^/                 /'
      break
    fi
    if [[ ! -s "$dest" ]]; then
      echo "EMPTY OUTPUT (see $log)"
      break
    fi
    relaid=$(python3 "$ROOT/pipeline/relayout.py" "$SOURCE" "$dest" "$layout")
    faults=$(python3 "$ROOT/pipeline/verify.py" "$CITY" "$layout") && faults=""
    if [[ -z "$faults" ]]; then
      echo "ok   $((SECONDS - start))s$([[ $rolled -gt 1 ]] && echo " (roll $rolled)")"
      printf '%s\n' "$relaid" | sed 's/^ */               /'
      break
    fi
    if [[ $rolled -ge $ATTEMPTS ]]; then
      echo "SHIPPED WITH FAULTS after $ATTEMPTS rolls"
      printf '%s\n' "$faults"
      printf '%s\n' "$relaid" | sed 's/^ */               /'
      break
    fi
  done
done
