import json
import math
import sys
from pathlib import Path

import spacing

"""The natural engine's router. Node positions come from the straightened
spacing solve; this stage only draws the edges: each one becomes a centripetal
Catmull-Rom segment whose tangents run through the chain neighbours, so a line
reads as one continuous stroke through its degree-2 stations and arrives
straight at junctions and termini (Fink et al., GD 2012). Same node and edge
set in and out, which is what the morph depends on. Deterministic by
construction (ADR-005): no seed, no wall clock, fixed iteration order."""

SAMPLES = 24
ALPHA = 0.5


def _interp(pa, pb, ta, tb, t):
    if tb == ta:
        return pa
    u = (t - ta) / (tb - ta)
    return (pa[0] + (pb[0] - pa[0]) * u, pa[1] + (pb[1] - pa[1]) * u)


def segment(p0, p1, p2, p3):
    chord = math.dist(p1, p2)
    if chord < 1e-9:
        return [p1, p2]
    t0 = 0.0
    t1 = t0 + max(math.dist(p0, p1), 1e-9) ** ALPHA
    t2 = t1 + chord ** ALPHA
    t3 = t2 + max(math.dist(p2, p3), 1e-9) ** ALPHA
    out = []
    for i in range(SAMPLES + 1):
        t = t1 + (t2 - t1) * i / SAMPLES
        a1 = _interp(p0, p1, t0, t1, t)
        a2 = _interp(p1, p2, t1, t2, t)
        a3 = _interp(p2, p3, t2, t3, t)
        b1 = _interp(a1, a2, t0, t2, t)
        b2 = _interp(a2, a3, t1, t3, t)
        out.append(_interp(b1, b2, t1, t2, t))
    return out


def route(src, dest):
    data = json.loads(Path(src).read_text())
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in data["features"] if f["geometry"]["type"] == "LineString"]
    if not points or not edges:
        raise SystemExit(f"{src}: expected a line graph, got {len(points)} nodes / {len(edges)} edges")

    to_xy, to_lonlat = spacing.projector([f["geometry"]["coordinates"] for f in points])
    place = {f["properties"]["id"]: to_xy(*f["geometry"]["coordinates"]) for f in points}

    adjacent = {}
    for edge in edges:
        props = edge["properties"]
        adjacent.setdefault(props["from"], []).append(props["to"])
        adjacent.setdefault(props["to"], []).append(props["from"])

    def anchor(node, towards):
        nbrs = adjacent[node]
        if len(nbrs) == 2:
            other = nbrs[1] if nbrs[0] == towards else nbrs[0]
            return place[other]
        here, there = place[node], place[towards]
        return (2 * here[0] - there[0], 2 * here[1] - there[1])

    routed = []
    for edge in edges:
        props = edge["properties"]
        a, b = props["from"], props["to"]
        if a not in place or b not in place:
            routed.append(edge)
            continue
        curve = segment(anchor(a, b), place[a], place[b], anchor(b, a))
        routed.append({**edge, "geometry": {"type": "LineString",
                                            "coordinates": [list(to_lonlat(*p)) for p in curve]}})

    Path(dest).write_text(json.dumps({**data, "features": points + routed}))
    print(f"ok   {len(routed)} edge(s) drawn as curves -> {dest}")


if __name__ == "__main__":
    route(sys.argv[1], sys.argv[2])
