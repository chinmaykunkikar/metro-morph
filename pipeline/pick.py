import json
import shutil
import sys
from pathlib import Path

import score
import verify

"""The gate's pick (ADR-002, ADR-012): given the candidate layouts for one
city, rank fault-free candidates by score penalty and copy the winner into
place. A candidate with verify faults loses to any fault-free one; if every
candidate faults, the least-bad ships anyway with its faults printed, because
the factory never stalls (ADR-007). The pick is recorded beside the layout so
the review queue and the goldens harness know which generator won."""


def rank(city, geo, candidates):
    table = []
    for name, path in candidates:
        if not Path(path).exists():
            continue
        faults = verify.check(city, path)
        scores = score.score(geo, path)
        table.append({"name": name, "path": str(path), "faults": faults, "scores": scores})
    return sorted(table, key=lambda row: (len(row["faults"]) > 0, row["scores"]["penalty"]))


def pick(city, geo, dest, record, candidates):
    table = rank(city, geo, candidates)
    if not table:
        raise SystemExit("no candidate layouts produced")
    winner = table[0]
    shutil.copy(winner["path"], dest)
    Path(record).write_text(json.dumps({
        "winner": winner["name"],
        "candidates": [
            {"name": row["name"], "penalty": row["scores"]["penalty"], "faults": len(row["faults"])}
            for row in table
        ],
    }, indent=2))
    print(f"{winner['name']} wins ({len(table)} candidate(s)) -> {dest}")
    for row in table:
        marker = "->" if row is winner else "  "
        print(f"   {marker} {row['name']}: penalty {row['scores']['penalty']}, {len(row['faults'])} fault(s)")
    for fault in winner["faults"]:
        print(f"   SHIPPED WITH FAULT: {fault}")


if __name__ == "__main__":
    city, geo, dest, record = sys.argv[1:5]
    rest = sys.argv[5:]
    pairs = [(rest[i], rest[i + 1]) for i in range(0, len(rest), 2)]
    pick(city, geo, dest, record, pairs)
