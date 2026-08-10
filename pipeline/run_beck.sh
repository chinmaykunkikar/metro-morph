#!/usr/bin/env bash
set -euo pipefail

CITY="${1:-bengaluru}"
STRAIGHT="${STRAIGHT:-1.0}"
IMAGE="${IMAGE:-loom-local}"
MIP_TIME="${MIP_TIME:-180}"
ROLLS="${ROLLS:-4}"
MODE="${MODE:-heur}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/data/out"
PY="$ROOT/.venv/bin/python3"
[[ -x "$PY" ]] || PY=python3
GRAPH="$OUT/$CITY-graph.json"

if [[ ! -f "$GRAPH" ]]; then
  echo "missing $GRAPH — run fetch_osm.py and osm2graph.py first" >&2
  exit 1
fi

GRID_SIZE="${GRID_SIZE:-$(python3 "$ROOT/pipeline/cityconfig.py" "$CITY" grid_size)}"
DIAG_PEN="${DIAG_PEN:-$(python3 "$ROOT/pipeline/cityconfig.py" "$CITY" diag_pen)}"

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

SPACED="$OUT/$CITY-beck-spaced.json"
printf '%-14s ' "spacing"
python3 "$ROOT/pipeline/spacing.py" "$GEO" "$SPACED" "$STRAIGHT" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'

PREPPED="$OUT/$CITY-beck-prepped.json"
printf '%-14s ' "loom"
if docker run --rm -i "$IMAGE" loom < "$SPACED" > "$PREPPED" 2> "$OUT/$CITY-beck-prep.log" && [[ -s "$PREPPED" ]]; then
  echo "ok"
  python3 "$ROOT/pipeline/stamp_ids.py" "$PREPPED" | sed 's/^/               /'
  SOURCE="$PREPPED"
else
  echo "FAILED — falling back to unordered graph (see $OUT/$CITY-beck-prep.log)"
  tail -3 "$OUT/$CITY-beck-prep.log" | sed 's/^/                 /'
  SOURCE="$SPACED"
fi

CANDIDATES=()
printf '%-14s ' "mip"
if "$PY" "$ROOT/pipeline/mip_layout.py" "$SOURCE" "$OUT/$CITY-cand-mip.json" --time-limit "$MIP_TIME" --city "$CITY"; then
  CANDIDATES+=(mip "$OUT/$CITY-cand-mip.json")
else
  echo "               skipped (no incumbent)"
fi

for roll in $(seq 1 "$ROLLS"); do
  printf '%-14s ' "octi $roll"
  raw="$OUT/$CITY-cand-octi$roll-raw.json"
  cand="$OUT/$CITY-cand-octi$roll.json"
  if docker run --rm -i "$IMAGE" \
       octi -b octilinear -g "$GRID_SIZE" -m "$MODE" --diag-pen "$DIAG_PEN" \
       < "$SOURCE" > "$raw" 2> "$OUT/$CITY-cand-octi$roll.log" && [[ -s "$raw" ]]; then
    python3 "$ROOT/pipeline/relayout.py" "$SOURCE" "$raw" "$cand" | sed 's/^ */ /' | head -1
    CANDIDATES+=("octi-$roll" "$cand")
  else
    echo "FAILED (see $OUT/$CITY-cand-octi$roll.log)"
  fi
  rm -f "$raw"
done

LAYOUT="$OUT/$CITY-beck-layout.json"
printf '%-14s ' "pick"
python3 "$ROOT/pipeline/pick.py" "$CITY" "$GEO" "$LAYOUT" "$OUT/$CITY-beck-pick.json" "${CANDIDATES[@]}" \
  | awk 'NR==1 {print} NR>1 {printf "               %s\n", $0}'
rm -f "$OUT/$CITY"-cand-*.json

printf '%-14s ' "preview"
python3 "$ROOT/pipeline/preview.py" "$LAYOUT" "$OUT/$CITY-beck.svg" "$CITY — beck"
