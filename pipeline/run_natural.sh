#!/usr/bin/env bash
set -euo pipefail

CITY="${1:-bengaluru}"
STRAIGHT="${STRAIGHT:-1.0}"
IMAGE="${IMAGE:-loom-local}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/data/out"
GRAPH="$OUT/$CITY-graph.json"

if [[ ! -f "$GRAPH" ]]; then
  echo "missing $GRAPH — run fetch_osm.py and osm2graph.py first" >&2
  exit 1
fi

printf '%-14s ' "classify"
python3 "$ROOT/pipeline/classify.py" "$GRAPH"

REPAIRED="$OUT/$CITY-repaired.json"
printf '%-14s ' "repair"
python3 "$ROOT/pipeline/repair.py" "$GRAPH" "$REPAIRED" "$OUT/$CITY-repairs.json" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

GEO="$OUT/$CITY-geo.json"
printf '%-14s ' "foreshorten"
python3 "$ROOT/pipeline/foreshorten.py" "$CITY" "$REPAIRED" "$GEO" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

SPACED="$OUT/$CITY-natural-spaced.json"
printf '%-14s ' "spacing"
python3 "$ROOT/pipeline/spacing.py" "$GEO" "$SPACED" "$STRAIGHT" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

PREPPED="$OUT/$CITY-natural-prepped.json"
printf '%-14s ' "loom"
if docker run --rm -i "$IMAGE" loom < "$SPACED" > "$PREPPED" 2> "$OUT/$CITY-natural-prep.log" && [[ -s "$PREPPED" ]]; then
  echo "ok"
  python3 "$ROOT/pipeline/stamp_ids.py" "$PREPPED" | sed 's/^/               /'
  SOURCE="$PREPPED"
else
  echo "FAILED — falling back to unordered graph (see $OUT/$CITY-natural-prep.log)"
  tail -3 "$OUT/$CITY-natural-prep.log" | sed 's/^/                 /'
  SOURCE="$SPACED"
fi

LAYOUT="$OUT/$CITY-natural-layout.json"
printf '%-14s ' "route"
python3 "$ROOT/pipeline/natural.py" "$SOURCE" "$LAYOUT"

printf '%-14s ' "verify"
if faults=$(python3 "$ROOT/pipeline/verify.py" "$CITY" "$LAYOUT"); then
  echo "ok"
else
  echo "FAULTS (deterministic layout, no re-roll; the gate will rank it)"
  printf '%s\n' "$faults"
fi

printf '%-14s ' "score"
python3 "$ROOT/pipeline/score.py" "$GEO" "$LAYOUT"

printf '%-14s ' "preview"
python3 "$ROOT/pipeline/preview.py" "$LAYOUT" "$OUT/$CITY-natural.svg" "$CITY — natural"
