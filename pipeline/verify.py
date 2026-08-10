import json
import math
import sys
from collections import defaultdict, deque
from pathlib import Path

import cityconfig

"""Checks the relationships a reader would notice, and fails the layout if one broke.

octi has no seed and its heuristic mode is not reproducible: the same spaced graph
gives a different octilinear placement every run, byte for byte. Mostly the
differences do not matter. Sometimes one does. Churchgate and Mumbai CSMT sit a
kilometre apart at the foot of the island city, closer together than one grid cell
of the 2.08 km suburban pitch, so octi is free to put CSMT on either side of the
Western Line and has been seen to put it 2.7 km west, which draws the Central Line
crossing straight over Western between Charni Road and Grant Road. Nobody who has
taken those trains would accept it.

Since there is no seed to fix, the pipeline runs octi again instead. That is worth
doing only if it can tell a good layout from a bad one, which is what this is.

The per-city relationships live in config/cities/: "parallel" holds two chains
that run alongside each other and must not swap sides (a line and the two
stations it runs between), "north_of" holds pairs where the first station must
print further north.
"""

# How many times its line's typical hop one edge may be before the station on the
# end of it is somewhere octi invented rather than placed. Every hop reaching the
# grid has already been capped at its mode's median, so after layout a line's edges
# sit within about 3x of each other; anything past this is not a long stretch of
# track, it is one station thrown across the sheet. The hexalinear solve put Mumbai
# Central 46 km from Grant Road against a 1.3 km median for the Western Line, and
# because its two neighbours both had to reach it, the Western Line drew as a pair
# of parallel diagonals running from the island city out past Kalyan.
STRAY = 6.0


def read(path):
    data = json.loads(Path(path).read_text())
    place, label = {}, {}
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        node = feature["properties"]["id"]
        place[node] = feature["geometry"]["coordinates"]
        label[node] = feature["properties"]["station_label"]
    on_line = defaultdict(set)
    for feature in data["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        pair = (feature["properties"]["from"], feature["properties"]["to"])
        for line in feature["properties"].get("lines", []):
            on_line[line["label"]].add(pair)
    return place, label, on_line, {name: node for node, name in label.items()}


def trace(on_line, line, start, end):
    """The shortest run of stations along one line between two of its stops."""
    adjacent = defaultdict(list)
    for a, b in on_line[line]:
        adjacent[a].append(b)
        adjacent[b].append(a)
    queue = deque([[start]])
    while queue:
        route = queue.popleft()
        if route[-1] == end:
            return route
        for node in adjacent[route[-1]]:
            if node not in route:
                queue.append(route + [node])
    return None


def crosses(p1, p2, p3, p4):
    side = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    a, b = side(p3, p4, p1), side(p3, p4, p2)
    c, d = side(p1, p2, p3), side(p1, p2, p4)
    return ((a > 0) != (b > 0)) and ((c > 0) != (d > 0))


def strays(place, label, on_line, bridged):
    """Stations sitting far enough off their line to be a placement failure.
    Pairs joined by a manufactured bridge (per the repair manifest) are
    exempt: the bridge's geographic length already breaks the ratio, and
    the manifest is the disclosure. Every real edge stays guarded."""
    faults = []
    for line, pairs in sorted(on_line.items()):
        spans = sorted(math.dist(place[a], place[b]) for a, b in pairs if a in place and b in place)
        if len(spans) < 3:
            continue
        typical = spans[len(spans) // 2]
        if typical <= 0:
            continue
        for a, b in sorted(pairs):
            if a not in place or b not in place:
                continue
            if frozenset((label[a], label[b])) in bridged:
                continue
            span = math.dist(place[a], place[b])
            if span > STRAY * typical:
                faults.append(f"{line} runs {span / typical:.0f}x its own typical hop from "
                              f"{label[a]} to {label[b]}")
    return faults


def check(city, path):
    rules = cityconfig.load(city)["verify"]
    place, label, on_line, node_of = read(path)
    manifest = Path(path).parent / f"{city}-repairs.json"
    bridged = set()
    if manifest.exists():
        for entry in json.loads(manifest.read_text()):
            if entry.get("stations"):
                bridged.add(frozenset(entry["stations"]))
    faults = strays(place, label, on_line, bridged)

    for (line_a, from_a, to_a), (line_b, from_b, to_b) in rules["parallel"]:
        missing = [n for n in (from_a, to_a, from_b, to_b) if n not in node_of]
        if missing:
            faults.append(f"cannot check {line_a}/{line_b}: no station called {missing[0]!r}")
            continue
        one = trace(on_line, line_a, node_of[from_a], node_of[to_a])
        two = trace(on_line, line_b, node_of[from_b], node_of[to_b])
        if one is None or two is None:
            faults.append(f"cannot check {line_a}/{line_b}: no route along one of them")
            continue
        for i in range(len(one) - 1):
            for j in range(len(two) - 1):
                if {one[i], one[i + 1]} & {two[j], two[j + 1]}:
                    continue
                if crosses(place[one[i]], place[one[i + 1]], place[two[j]], place[two[j + 1]]):
                    faults.append(f"{line_a} crosses {line_b}: {label[one[i]]} to "
                                  f"{label[one[i + 1]]} over {label[two[j]]} to {label[two[j + 1]]}")

    for upper, lower in rules["north_of"]:
        if upper not in node_of or lower not in node_of:
            continue
        if place[node_of[upper]][1] <= place[node_of[lower]][1]:
            faults.append(f"{upper} is not north of {lower}")

    return faults


if __name__ == "__main__":
    city, path = sys.argv[1], sys.argv[2]
    problems = check(city, path)
    for problem in problems:
        print(f"    {problem}")
    sys.exit(1 if problems else 0)
