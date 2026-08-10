import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

import cityconfig

"""Pulls a named outer branch in toward its junction, for the geographic frame only.

Mumbai's suburban reach is real: Kasara is 88 km from the density centre and
Khopoli 61, against a median station spacing of 1.5 km. Drawn at true scale those
two branches claim three quarters of the field's radius to carry 25 of 185
stations, and the island city, which is where the network is actually dense and
interesting, collapses into a thumbnail in the corner.

The fix is per-branch and it is a homothety about the junction, so it is not the
radial warp this replaced. Scaling one chain about a fixed point maps straight to
straight and leaves every bearing alone: the Kasara branch still leaves Kalyan to
the north-east and still carries its own wiggle, at a fraction of its reach. What
changes is only how far out the branch runs, which is the one thing a printed map is
always already lying about. The reference MMR map lies harder, stacking both
branches as even columns pinned to the sheet edge.

At 9% both branches read as short stubs marking a direction, which is deliberate:
at 30% they still claimed a third of the width for two lines of nothing.

Geographic frame only, on purpose. The schematic gets its spacing from spacing.py,
which gives these branches the same station pitch as everything else, so the morph
has Kasara travel outward as the geography gives way.

Detection is automatic: a terminus branch fires when it claims more than twice
its station share of the field radius, and the factor is solved so its claim
comes back to that share, floored so the branch still reads as a direction.
The rule reproduces Mumbai's hand-tuned 9% within a point. An explicit
"foreshorten" entry in the city config overrides the automatic plan entirely.

A "drop_stations" list in the config removes stations the source data carries
past a service's real terminus (Mumbai's Dativali, a freight-line stop tacked
onto the Vasai Road-Diva service) before any branch is measured.
"""

TRIGGER = 2.0
MIN_CHAIN = 4
FLOOR = 0.05


def chain_to_junction(adjacent, start):
    """The run of degree-2 stations from a terminus inward, ending on the first
    station that is not one. Returns None if the terminus is not a terminus."""
    if len(adjacent[start]) != 1:
        return None
    chain = [start]
    previous, current = start, adjacent[start][0]
    while True:
        chain.append(current)
        if len(adjacent[current]) != 2:
            return chain
        nxt = [n for n in adjacent[current] if n != previous]
        if not nxt:
            return chain
        previous, current = current, nxt[0]


def auto_plan(points, by_label, adjacent):
    lat0 = statistics.fmean(f["geometry"]["coordinates"][1] for f in points.values())
    scale = math.cos(math.radians(lat0))
    place = {n: (f["geometry"]["coordinates"][0] * 111320.0 * scale,
                 f["geometry"]["coordinates"][1] * 110540.0) for n, f in points.items()}
    cx = statistics.fmean(p[0] for p in place.values())
    cy = statistics.fmean(p[1] for p in place.values())
    radius = max(math.dist((cx, cy), p) for p in place.values()) or 1.0

    plan = {}
    for label, node in sorted(by_label.items()):
        if len(adjacent[node]) != 1:
            continue
        chain = chain_to_junction(adjacent, node)
        if chain is None or len(chain) - 1 < MIN_CHAIN:
            continue
        if len(adjacent[chain[-1]]) == 1:
            continue
        junction = chain[-1]
        reach = max(math.dist(place[junction], place[c]) for c in chain[:-1])
        share = (len(chain) - 1) / len(points)
        extent = reach / radius
        if extent > TRIGGER * share:
            plan[label] = max(FLOOR, round(TRIGGER * share / extent, 3))
    return plan


def drop_stations(data, labels):
    doomed = {
        f["properties"]["id"]
        for f in data["features"]
        if f["geometry"]["type"] == "Point" and f["properties"]["station_label"] in labels
    }
    features = [
        f for f in data["features"]
        if not (f["geometry"]["type"] == "Point" and f["properties"]["id"] in doomed)
        and not (f["geometry"]["type"] == "LineString"
                 and (f["properties"]["from"] in doomed or f["properties"]["to"] in doomed))
    ]
    return {**data, "features": features}, len(doomed)


def apply(city, src, dest):
    data = json.loads(Path(src).read_text())
    config = cityconfig.load(city)

    dropped = 0
    if config["drop_stations"]:
        data, dropped = drop_stations(data, set(config["drop_stations"]))

    points = {
        f["properties"]["id"]: f
        for f in data["features"]
        if f["geometry"]["type"] == "Point"
    }
    by_label = {f["properties"]["station_label"]: i for i, f in points.items()}

    adjacent = defaultdict(list)
    for feature in data["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        a, b = feature["properties"]["from"], feature["properties"]["to"]
        adjacent[a].append(b)
        adjacent[b].append(a)

    explicit = config["foreshorten"]
    if explicit == "none":
        plan = {}
        mode = "disabled"
    else:
        plan = explicit or auto_plan(points, by_label, adjacent)
        mode = "config" if explicit else "auto"
    if not plan:
        Path(dest).write_text(json.dumps(data))
        print(f"no foreshortening for {city} -> {dest}")
        if dropped:
            print(f"   dropped {dropped} station(s): {', '.join(sorted(config['drop_stations']))}")
        return

    notes = []
    if dropped:
        notes.append(f"dropped {dropped} station(s): {', '.join(sorted(config['drop_stations']))}")
    for terminus, factor in sorted(plan.items()):
        node = by_label.get(terminus)
        if node is None:
            notes.append(f"WARN no station called {terminus!r}")
            continue
        chain = chain_to_junction(adjacent, node)
        if chain is None:
            notes.append(f"WARN {terminus!r} has {len(adjacent[node])} edges, not a terminus")
            continue

        junction = chain[-1]
        ox, oy = points[junction]["geometry"]["coordinates"]
        pull = lambda x, y: [ox + (x - ox) * factor, oy + (y - oy) * factor]
        members = set(chain)

        for sid in chain[:-1]:
            x, y = points[sid]["geometry"]["coordinates"]
            points[sid]["geometry"]["coordinates"] = pull(x, y)
        for feature in data["features"]:
            if feature["geometry"]["type"] != "LineString":
                continue
            props = feature["properties"]
            if props["from"] not in members or props["to"] not in members:
                continue
            feature["geometry"]["coordinates"] = [pull(x, y) for x, y in feature["geometry"]["coordinates"]]

        notes.append(f"{terminus} branch: {len(chain) - 1} edge(s) back to "
                     f"{points[junction]['properties']['station_label']}, pulled to {factor:.0%}")

    Path(dest).write_text(json.dumps(data))
    print(f"{len(plan)} branch(es) ({mode}) -> {dest}")
    for note in notes:
        print(f"   {note}")


if __name__ == "__main__":
    apply(sys.argv[1], sys.argv[2], sys.argv[3])
