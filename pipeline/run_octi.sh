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

for grid in $GRIDS; do
  dest="$OUT/$CITY-$grid.json"
  log="$OUT/$CITY-$grid.log"
  printf '%-14s ' "$grid"
  start=$SECONDS
  if docker run --rm -i "$IMAGE" \
       octi -b "$grid" -g "$GRID_SIZE" -m "$MODE" \
       < "$GRAPH" > "$dest" 2> "$log"; then
    elapsed=$((SECONDS - start))
    if [[ -s "$dest" ]]; then
      echo "ok   ${elapsed}s   $(wc -c < "$dest" | tr -d ' ') bytes"
    else
      echo "EMPTY OUTPUT (see $log)"
    fi
  else
    echo "FAILED (see $log)"
    tail -3 "$log" | sed 's/^/                 /'
  fi
done
