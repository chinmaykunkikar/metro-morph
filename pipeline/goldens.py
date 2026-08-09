import json
import shutil
import sys
import tempfile
from pathlib import Path

import foreshorten
import natural
import repair
import spacing

"""Golden plates (ADR-005): an approved layout is stored under data/golden/ and
re-derived on every CI run (ADR-010). A diff is a failure until the designer
approves the change.

The check is network-free and Docker-free: it re-runs the pure-Python stages.
Leg one re-derives the spaced graph from the tracked city graph (repair,
foreshorten, spacing). Leg two re-routes from the tracked loom output. The
loom stage itself is a tracked artifact, not re-run here; a loom upgrade
re-approves through the normal queue."""

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "out"
GOLDEN = ROOT / "data" / "golden"
STRAIGHT = 1.0


def approve(city):
    src = OUT / f"{city}-natural-layout.json"
    if not src.exists():
        raise SystemExit(f"no layout at {src}; run pipeline/run_natural.sh {city} first")
    GOLDEN.mkdir(parents=True, exist_ok=True)
    shutil.copy(src, GOLDEN / f"{city}-natural.json")
    shutil.copy(OUT / f"{city}-natural-spaced.json", GOLDEN / f"{city}-natural-spaced.json")
    print(f"approved {city}: layout and spaced graph stored under {GOLDEN}")


def rederive(city, workdir):
    graph = OUT / f"{city}-graph.json"
    prepped = OUT / f"{city}-natural-prepped.json"
    repaired = workdir / f"{city}-repaired.json"
    geo = workdir / f"{city}-geo.json"
    spaced = workdir / f"{city}-spaced.json"
    layout = workdir / f"{city}-layout.json"

    repair.run(graph, repaired, workdir / f"{city}-repairs.json")
    foreshorten.apply(city, repaired, geo)
    spacing.apply(geo, spaced, STRAIGHT)
    source = prepped if prepped.exists() else spaced
    natural.route(source, layout)
    return spaced, layout


def same(a, b):
    return json.loads(Path(a).read_text()) == json.loads(Path(b).read_text())


def check():
    goldens = sorted(GOLDEN.glob("*-natural.json")) if GOLDEN.exists() else []
    if not goldens:
        print("no golden plates yet; approve one with: python3 pipeline/goldens.py approve <city>")
        return 0
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        workdir = Path(tmp)
        for golden in goldens:
            city = golden.name.replace("-natural.json", "")
            spaced, layout = rederive(city, workdir)
            if not same(spaced, GOLDEN / f"{city}-natural-spaced.json"):
                failures.append(f"{city}: the placer output drifted from the approved spaced graph")
            if not same(layout, golden):
                failures.append(f"{city}: the routed layout drifted from the approved plate")
    if failures:
        for failure in failures:
            print(f"GOLDEN DIFF  {failure}")
        return 1
    print(f"{len(goldens)} golden plate(s) re-derived identically")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["approve"]:
        approve(sys.argv[2])
    else:
        sys.exit(check())
