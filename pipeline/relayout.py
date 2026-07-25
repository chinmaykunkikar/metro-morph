import bisect
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

"""octi will not preserve Mumbai's topology: where corridors run parallel it
collapses stations from different lines onto shared grid cells and rewires the
adjacency (best measured was 93% of edges preserved, and no flag reached 100%).

So octi is used as a node placer, not a layout engine. We keep our own topology
and take only octi's positions, which makes every layout share one node and edge
set by construction.

Taking only the positions means we owe the routing. Drawing each edge as a
straight chord between its placed endpoints is what made Mumbai look wrong: octi
places stations on the grid and its own drawing is octilinear to within 0.2% of
its length, but two stations on the grid are not generally at a multiple of 45
degrees from each other, so the chords came out at arbitrary shallow angles and a
fifth of the ink stopped being octilinear."""


def octilinear(a, b):
    """One diagonal with the excess split evenly at both ends, so every segment
    runs at a multiple of 45 degrees and the bend sits in the middle of the edge
    rather than against a station."""
    (x1, y1), (x2, y2) = a, b
    dx, dy = x2 - x1, y2 - y1
    ax, ay = abs(dx), abs(dy)

    # Already axis-aligned or already a true diagonal.
    if ax < 1e-9 or ay < 1e-9 or abs(ax - ay) < 1e-9:
        return [list(a), list(b)]

    sx = 1 if dx > 0 else -1
    sy = 1 if dy > 0 else -1
    diagonal = min(ax, ay)
    run = (max(ax, ay) - diagonal) / 2.0

    if ax > ay:
        first = (x1 + sx * run, y1)
        second = (first[0] + sx * diagonal, y1 + sy * diagonal)
    else:
        first = (x1, y1 + sy * run)
        second = (x1 + sx * diagonal, first[1] + sy * diagonal)
    return [list(a), list(first), list(second), list(b)]


# How far a through-station may be pulled off octi's placement, as a multiple of
# the median distance between neighbouring stations. Higher straightens harder.
CHAIN_TOLERANCE = 3.0


def hypot(a, b):
    return math.hypot(b[0] - a[0], b[1] - a[1])


def perpendicular(point, start, end):
    dx, dy = end[0] - start[0], end[1] - start[1]
    span = math.hypot(dx, dy)
    if span < 1e-12:
        return hypot(point, start)
    return abs(dx * (start[1] - point[1]) - dy * (start[0] - point[0])) / span


def keypoints(points, epsilon):
    """Douglas-Peucker, returning the indices worth keeping."""
    if len(points) < 3:
        return list(range(len(points)))
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        lo, hi = stack.pop()
        worst, at = 0.0, -1
        for i in range(lo + 1, hi):
            d = perpendicular(points[i], points[lo], points[hi])
            if d > worst:
                worst, at = d, i
        if at > 0 and worst > epsilon:
            keep.add(at)
            stack.extend([(lo, at), (at, hi)])
    return sorted(keep)


def route(points, epsilon):
    """One octilinear path through a whole chain of stations.

    Routing every edge separately is what made long shallow runs read as a
    staircase: each station-to-station hop got its own little elbow, so thirty
    stations along one diagonal produced thirty jogs. Simplifying the chain first
    keeps the direction changes that are really there and drops the wobble, then
    each surviving leg is routed octilinearly and the stations are redistributed
    along it, which is how a printed diagram runs one line through many stops."""
    keys = keypoints(points, epsilon)
    path = [list(points[keys[0]])]
    for i in range(len(keys) - 1):
        leg = octilinear(points[keys[i]], points[keys[i + 1]])
        path.extend(leg[1:])
    return path


def measure(path):
    cum = [0.0]
    for i in range(1, len(path)):
        cum.append(cum[-1] + hypot(path[i - 1], path[i]))
    return cum


def walk(path, cum, target):
    """The point at a given arc length, plus the index it follows."""
    if target <= 0:
        return list(path[0]), 0
    if target >= cum[-1]:
        return list(path[-1]), len(path) - 1
    i = bisect.bisect_right(cum, target) - 1
    span = cum[i + 1] - cum[i]
    t = 0.0 if span < 1e-12 else (target - cum[i]) / span
    return [path[i][0] + (path[i + 1][0] - path[i][0]) * t,
            path[i][1] + (path[i + 1][1] - path[i][1]) * t], i


def positions(path):
    data = json.loads(Path(path).read_text())
    out = {}
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        sid = feature["properties"].get("station_id")
        if sid is not None:
            out[sid] = feature["geometry"]["coordinates"]
    return out


def relayout(source_path, layout_path, out_path):
    source = json.loads(Path(source_path).read_text())
    placed = positions(layout_path)

    node_sid = {}
    missing = []
    features = []
    for feature in source["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        props = feature["properties"]
        sid = props["station_id"]
        node_sid[props["id"]] = sid
        if sid not in placed:
            missing.append(props.get("station_label") or sid)
            continue
        moved = dict(feature)
        moved["geometry"] = {"type": "Point", "coordinates": placed[sid]}
        features.append(moved)

    # Topology first, so chains can be found before anything is drawn.
    edges = []
    dropped = 0
    for feature in source["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        props = feature["properties"]
        a = node_sid.get(props["from"])
        b = node_sid.get(props["to"])
        if a not in placed or b not in placed or a == b:
            dropped += 1
            continue
        edges.append((a, b, feature))

    adjacent = defaultdict(list)
    for a, b, _ in edges:
        adjacent[a].append(b)
        adjacent[b].append(a)

    # Only junctions anchor. Anchoring wherever the line set changed as well cut
    # every shared corridor into short legs, and since each leg is routed with its
    # own elbow, a run through several of them came out as a staircase. A station
    # where one line ends and another carries on still lies on a straight track.
    anchors = {sid for sid in adjacent if len(adjacent[sid]) != 2}

    spans = [hypot(placed[a], placed[b]) for a, b, _ in edges]
    spans.sort()
    epsilon = CHAIN_TOLERANCE * (spans[len(spans) // 2] if spans else 0.0)

    chains = []
    seen = set()
    for anchor in sorted(anchors):
        for first in adjacent[anchor]:
            if (anchor, first) in seen:
                continue
            chain = [anchor, first]
            while chain[-1] not in anchors:
                nxt = [n for n in adjacent[chain[-1]] if n != chain[-2]]
                if not nxt:
                    break
                chain.append(nxt[0])
            seen.add((anchor, first))
            seen.add((chain[-1], chain[-2]))
            if len(chain) > 2:
                chains.append(chain)

    # Straighten each chain and slide its through-stations onto the result.
    routed = {}
    for chain in chains:
        original = [placed[sid] for sid in chain]
        path = route(original, epsilon)
        cum = measure(path)
        before = measure(original)
        if cum[-1] < 1e-12 or before[-1] < 1e-12:
            continue
        marks = []
        for i, sid in enumerate(chain):
            point, at = walk(path, cum, cum[-1] * (before[i] / before[-1]))
            marks.append((point, at))
            if sid not in anchors:
                placed[sid] = point
        for i in range(len(chain) - 1):
            (start, from_i), (end, to_i) = marks[i], marks[i + 1]
            middle = [list(p) for p in path[from_i + 1:to_i + 1]]
            leg = [start] + [p for p in middle if hypot(p, start) > 1e-9] + [end]
            routed[frozenset((chain[i], chain[i + 1]))] = leg

    for feature in features:
        if feature["geometry"]["type"] == "Point":
            feature["geometry"]["coordinates"] = placed[feature["properties"]["station_id"]]

    for a, b, feature in edges:
        redrawn = dict(feature)
        leg = routed.get(frozenset((a, b)))
        if leg is None:
            leg = octilinear(placed[a], placed[b])
        elif hypot(leg[0], placed[a]) > hypot(leg[0], placed[b]):
            leg = leg[::-1]
        redrawn["geometry"] = {"type": "LineString", "coordinates": [list(p) for p in leg]}
        features.append(redrawn)

    Path(out_path).write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    nodes = sum(1 for f in features if f["geometry"]["type"] == "Point")
    edges = sum(1 for f in features if f["geometry"]["type"] == "LineString")
    note = f", {len(missing)} unplaced" if missing else ""
    print(f"  relayout -> {out_path}  ({nodes} nodes, {edges} edges{note})")
    if missing:
        print(f"    unplaced: {', '.join(m[:22] for m in missing[:5])}")
    if dropped:
        print(f"    dropped {dropped} edge(s) with an unplaced endpoint")


if __name__ == "__main__":
    relayout(sys.argv[1], sys.argv[2], sys.argv[3])
