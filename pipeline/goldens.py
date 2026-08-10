import json
import shutil
import sys
import tempfile
from pathlib import Path

import cityconfig
import foreshorten
import repair
import spacing

"""Golden plates (ADR-005): an approved beck layout is stored under
data/golden/ and re-derived on every CI run (ADR-010). A diff is a failure
until the designer approves the change.

The check is network-free and Docker-free. Leg one re-derives the spaced
graph from the tracked city graph (repair, foreshorten, spacing). Leg two
depends on which generator won the pick: a MIP winner is re-solved from the
tracked loom output and compared byte for byte, since the solver is
deterministic; an octi winner cannot be re-derived without Docker and a
non-seeded heuristic, so the stored artifact itself is the record and git
guards it. A golden marked frozen is treated like an octi winner regardless
of generator: a legacy-model solve or designer override the current factory
would not reproduce. The pick record travels into the golden dir to say
which case applies."""

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "out"
GOLDEN = ROOT / "data" / "golden"
STRAIGHT = 1.0
MIP_TIME = 300.0


def approve(city, frozen=False):
    """Store the current plate as golden. A frozen golden is one the current
    factory would not reproduce, kept on the designer's word: a legacy-model
    solve or a preference override. Its bytes are guarded by git alone; the
    check still re-derives its spaced graph but never re-solves it."""
    layout = OUT / f"{city}-beck-layout.json"
    if not layout.exists():
        raise SystemExit(f"no layout at {layout}; run pipeline/run_beck.sh {city} first")
    GOLDEN.mkdir(parents=True, exist_ok=True)
    shutil.copy(layout, GOLDEN / f"{city}-beck.json")
    shutil.copy(OUT / f"{city}-beck-spaced.json", GOLDEN / f"{city}-beck-spaced.json")
    record = json.loads((OUT / f"{city}-beck-pick.json").read_text())
    if frozen:
        record["frozen"] = True
    (GOLDEN / f"{city}-beck-pick.json").write_text(json.dumps(record, indent=2))
    note = "frozen, " if frozen else ""
    print(f"approved {city} ({note}{record['winner']} winner): layout, spaced graph, and pick stored under {GOLDEN}")


def same(a, b):
    return json.loads(Path(a).read_text()) == json.loads(Path(b).read_text())


def check():
    goldens = sorted(GOLDEN.glob("*-beck.json")) if GOLDEN.exists() else []
    if not goldens:
        print("no golden plates yet; approve one with: python3 pipeline/goldens.py approve <city>")
        return 0
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        workdir = Path(tmp)
        for golden in goldens:
            city = golden.name.replace("-beck.json", "")
            repaired = workdir / f"{city}-repaired.json"
            geo = workdir / f"{city}-geo.json"
            spaced = workdir / f"{city}-spaced.json"
            repair.run(OUT / f"{city}-graph.json", repaired, workdir / f"{city}-repairs.json")
            foreshorten.apply(city, repaired, geo)
            lines = OUT / f"{city}-lines.json"
            if lines.exists():
                shutil.copy(lines, workdir / f"{city}-lines.json")
            spacing.apply(geo, spaced, STRAIGHT)
            if not same(spaced, GOLDEN / f"{city}-beck-spaced.json"):
                failures.append(f"{city}: the placer output drifted from the approved spaced graph")

            record = json.loads((GOLDEN / f"{city}-beck-pick.json").read_text())
            if record["winner"] != "mip" or record.get("frozen"):
                continue
            import mip_layout
            resolved = workdir / f"{city}-mip.json"
            config = cityconfig.load(city)
            mip_layout.layout(OUT / f"{city}-beck-prepped.json", resolved, MIP_TIME,
                              config["mip_diag_pen"], config["mip_vertical"], config["mip_west_of"],
                              config["mip_split"])
            if not same(resolved, golden):
                failures.append(f"{city}: the MIP layout drifted from the approved plate")
    if failures:
        for failure in failures:
            print(f"GOLDEN DIFF  {failure}")
        return 1
    print(f"{len(goldens)} golden plate(s) re-derived identically")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["approve"]:
        approve(sys.argv[2], frozen="--frozen" in sys.argv[3:])
    else:
        sys.exit(check())
