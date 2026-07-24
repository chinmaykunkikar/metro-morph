#!/usr/bin/env bash
set -euo pipefail

CITY="${1:-bengaluru}"
GRIDS="${GRIDS:-octilinear orthoradial hexalinear ortholinear}"
MODE="${MODE:-heur}"
GRID_SIZE="${GRID_SIZE:-100%}"
IMAGE="${IMAGE:-loom-local}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/data/out"
GRAPH="$OUT/$CITY-graph.json"

if [[ ! -f "$GRAPH" ]]; then
  echo "missing $GRAPH — run fetch_osm.py and osm2graph.py first" >&2
  exit 1
fi

# Radial warp first: it magnifies the dense core so a uniform grid can serve both
# the island city and the 100 km suburban reach. Identity for compact networks.
WARPED="$OUT/$CITY-warped.json"
printf '%-14s ' "warp"
python3 "$ROOT/pipeline/warp.py" "$GRAPH" "$WARPED" "$CITY" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

# loom orders lines that share a corridor. topo is deliberately NOT in this chain:
# osm2graph already merges shared corridors into single edges, and topo re-splits
# them at junctions, which destroys the station-to-station correspondence the morph
# depends on (it cost 71 of 254 Mumbai edges).
PREPPED="$OUT/$CITY-prepped.json"
printf '%-14s ' "loom"
if docker run --rm -i "$IMAGE" loom < "$WARPED" > "$PREPPED" 2> "$OUT/$CITY-prep.log" && [[ -s "$PREPPED" ]]; then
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
  SOURCE="$WARPED"
fi

for grid in $GRIDS; do
  dest="$OUT/$CITY-$grid.json"
  log="$OUT/$CITY-$grid.log"
  printf '%-14s ' "$grid"
  start=$SECONDS
  if docker run --rm -i "$IMAGE" \
       octi -b "$grid" -g "$GRID_SIZE" -m "$MODE" \
       < "$SOURCE" > "$dest" 2> "$log"; then
    elapsed=$((SECONDS - start))
    if [[ -s "$dest" ]]; then
      echo "ok   ${elapsed}s"
      python3 "$ROOT/pipeline/relayout.py" "$SOURCE" "$dest" "$OUT/$CITY-$grid-layout.json" \
        | sed 's/^ */               /'
    else
      echo "EMPTY OUTPUT (see $log)"
    fi
  else
    echo "FAILED (see $log)"
    tail -3 "$log" | sed 's/^/                 /'
  fi
done
