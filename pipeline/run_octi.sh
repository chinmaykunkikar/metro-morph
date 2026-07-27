#!/usr/bin/env bash
set -euo pipefail

CITY="${1:-bengaluru}"
GRIDS="${GRIDS:-octilinear orthoradial hexalinear ortholinear}"
MODE="${MODE:-heur}"
# octi sizes its grid off the input, and one cell has to be fine enough to resolve
# the closest pair of stations a reader cares about telling apart. Mumbai's cell at
# 100% comes out around the 2.08 km suburban pitch, and Churchgate sits 1.0 km from
# Mumbai CSMT, so both snapped to the same row and the two lines everyone rides up
# the island printed level with each other. 45% resolves them; 55% and 70% do not.
case "$CITY" in
  mumbai) DEFAULT_GRID_SIZE=45% ;;
  *)      DEFAULT_GRID_SIZE=100% ;;
esac
GRID_SIZE="${GRID_SIZE:-$DEFAULT_GRID_SIZE}"
# Cost of a diagonal against an axis, and it has to be per city.
#
# Mumbai at octi's default .5 comes out 54.6% axis-aligned by length and reads as a
# tangle; 1.5 takes it to 77.3% and past that nothing more moves. Bengaluru wants
# the opposite: with only three lines and no congestion, cheap diagonals give it
# long clean 45 degree runs into Madavara, Challaghatta and Bommasandra, which is
# the whole character of the plate. Penalising them globally to fix Mumbai turned
# Bengaluru into right angles with apologetic little jogs.
case "$CITY" in
  mumbai) DEFAULT_DIAG_PEN=1.5 ;;
  *)      DEFAULT_DIAG_PEN=0.5 ;;
esac
DIAG_PEN="${DIAG_PEN:-$DEFAULT_DIAG_PEN}"
IMAGE="${IMAGE:-loom-local}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/data/out"
GRAPH="$OUT/$CITY-graph.json"

if [[ ! -f "$GRAPH" ]]; then
  echo "missing $GRAPH — run fetch_osm.py and osm2graph.py first" >&2
  exit 1
fi

# Both frames start from the foreshortened graph, because both had the same problem:
# two branches carrying 25 of 185 stations were claiming half the width. Cutting them
# only in the geographic frame fixed the map you scroll past and left the plate, which
# is the artefact, still mostly empty on the right.
GEO="$OUT/$CITY-geo.json"
printf '%-14s ' "foreshorten"
python3 "$ROOT/pipeline/foreshorten.py" "$CITY" "$GRAPH" "$GEO" \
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
