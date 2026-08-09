import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

import highspy

import spacing

"""The Nöllenburg-Wolff layout stage (ADR-012), layout only (ADR-013).

Hard constraints: every edge takes one of the eight octilinear directions,
restricted to its geographic octant plus or minus one sector (the published
speedup, which also bounds relative-position drift to 45 degrees); a minimum
edge length per direction. Soft costs, minimized as a weighted sum: bends
along a line (the Beck discipline of ADR-011, weighted dominant), deviation
from the geographic octant, and total edge length, which stands in for
uniformity the way the paper's R5 does.

Known ceilings, deliberate for v1: no planarity constraints and no cyclic
edge-order constraints, so a crossing the sector restriction permits can
appear; verify.py and the scoring gate catch these downstream, and the
upgrade path is iterative crossing elimination between re-solves. Labels
never enter the model (ADR-013).

Deterministic (ADR-005): single thread, fixed seed, fixed variable order.
"""

LMIN_SHARE = 0.6
W_BEND = 8.0
W_DEV = 1.0
W_LEN = 1.0
ROOT2 = math.sqrt(2.0)


def octant(dx, dy):
    return round(math.atan2(dy, dx) / (math.pi / 4)) % 8


def read(src):
    data = json.loads(Path(src).read_text())
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in data["features"] if f["geometry"]["type"] == "LineString"]
    if not points or not edges:
        raise SystemExit(f"{src}: expected a line graph, got {len(points)} nodes / {len(edges)} edges")
    return data, points, edges


def build(points, edges):
    to_xy, to_lonlat = spacing.projector([f["geometry"]["coordinates"] for f in points])
    place = {f["properties"]["id"]: to_xy(*f["geometry"]["coordinates"]) for f in points}

    xs = [p[0] for p in place.values()]
    ys = [p[1] for p in place.values()]
    shift = (min(xs), min(ys))
    place = {n: (p[0] - shift[0], p[1] - shift[1]) for n, p in place.items()}
    span = max(max(xs) - min(xs), max(ys) - min(ys), 1.0)

    live = []
    for edge in edges:
        props = edge["properties"]
        a, b = props["from"], props["to"]
        if a in place and b in place and math.dist(place[a], place[b]) > 1e-9:
            live.append(edge)

    lengths = sorted(math.dist(place[e["properties"]["from"]], place[e["properties"]["to"]]) for e in live)
    lmin = LMIN_SHARE * lengths[len(lengths) // 2]
    return place, to_lonlat, shift, span, live, lmin


def axes(k, xu, yu, xv, yv):
    if k == 0:
        return yv - yu, xv - xu, False
    if k == 1:
        return (xv - yv) - (xu - yu), xv - xu, True
    if k == 2:
        return xv - xu, yv - yu, False
    if k == 3:
        return (xv + yv) - (xu + yu), yv - yu, True
    if k == 4:
        return yv - yu, xu - xv, False
    if k == 5:
        return (xv - yv) - (xu - yu), xu - xv, True
    if k == 6:
        return xv - xu, yu - yv, False
    return (xv + yv) - (xu + yu), xv - xu, True


def line_pairs(live):
    """One bend term per (station, edge, edge) with a line running through,
    deduped so a shared corridor is not charged once per line it carries."""
    by_line = defaultdict(lambda: defaultdict(list))
    for i, edge in enumerate(live):
        props = edge["properties"]
        for line in props.get("lines", []):
            by_line[line["label"]][props["from"]].append(i)
            by_line[line["label"]][props["to"]].append(i)
    pairs = set()
    for stations in by_line.values():
        for station, incident in stations.items():
            if len(incident) == 2:
                pairs.add((station, min(incident), max(incident)))
    return sorted(pairs)


def solve(place, span, live, lmin, time_limit):
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("threads", 1)
    h.setOptionValue("random_seed", 0)
    h.setOptionValue("time_limit", float(time_limit))

    bound = 1.5 * span
    cross_m = 2.0 * bound
    along_m = bound + lmin
    nodes = sorted(place)
    x = {n: h.addVariable(lb=0.0, ub=bound) for n in nodes}
    y = {n: h.addVariable(lb=0.0, ub=bound) for n in nodes}

    centroid = (sum(p[0] for p in place.values()) / len(place),
                sum(p[1] for p in place.values()) / len(place))
    root = min(nodes, key=lambda n: math.dist(place[n], centroid))
    h.addConstr(x[root] == place[root][0])
    h.addConstr(y[root] == place[root][1])

    choice = []
    objective = 0
    for edge in live:
        props = edge["properties"]
        a, b = props["from"], props["to"]
        home = octant(place[b][0] - place[a][0], place[b][1] - place[a][1])
        cands = {}
        for offset in (-1, 0, 1):
            k = (home + offset) % 8
            d = h.addBinary()
            cands[k] = d
            objective += W_DEV * abs(offset) * d
            cross, along, diagonal = axes(k, x[a], y[a], x[b], y[b])
            floor = lmin / ROOT2 if diagonal else lmin
            h.addConstr(cross <= cross_m * (1 - d))
            h.addConstr(cross >= -cross_m * (1 - d))
            h.addConstr(along >= floor - along_m * (1 - d))
        h.addConstr(sum(cands.values()) == 1)
        extent = h.addVariable(lb=0.0, ub=bound)
        for k, d in cands.items():
            _, along, _ = axes(k, x[a], y[a], x[b], y[b])
            h.addConstr(extent >= along - along_m * (1 - d))
        objective += (W_LEN / lmin) * extent
        choice.append((edge, cands))

    outgoing = defaultdict(lambda: defaultdict(list))
    for edge, cands in choice:
        props = edge["properties"]
        for k, d in cands.items():
            outgoing[props["from"]][k].append(d)
            outgoing[props["to"]][(k + 4) % 8].append(d)
    for node in sorted(outgoing):
        for k in sorted(outgoing[node]):
            if len(outgoing[node][k]) > 1:
                h.addConstr(sum(outgoing[node][k]) <= 1)

    for station, i, j in line_pairs(live):
        first, fc = choice[i]
        second, sc = choice[j]
        out1 = 0 if first["properties"]["from"] == station else 4
        out2 = 0 if second["properties"]["from"] == station else 4
        for k1, d1 in fc.items():
            for k2, d2 in sc.items():
                gap = ((k1 + out1) - (k2 + out2)) % 8
                turn = 4 - min(gap, 8 - gap)
                if turn == 0:
                    continue
                p = h.addVariable(lb=0.0, ub=1.0)
                h.addConstr(p >= d1 + d2 - 1)
                objective += W_BEND * turn * p

    h.minimize(objective)
    status = h.getModelStatus()
    solved = {n: (h.val(x[n]), h.val(y[n])) for n in nodes}
    return status, solved, h.getObjectiveValue()


def layout(src, dest, time_limit):
    data, points, edges = read(src)
    place, to_lonlat, shift, span, live, lmin = build(points, edges)
    status, solved, objective = solve(place, span, live, lmin, time_limit)

    name = str(status).split(".")[-1]
    if name not in ("kOptimal", "kTimeLimit"):
        raise SystemExit(f"solver returned {name}; no layout written")
    if name == "kTimeLimit" and all(v == 0.0 for p in solved.values() for v in p):
        raise SystemExit("time limit hit before any incumbent; no layout written")

    position = {n: (p[0] + shift[0], p[1] + shift[1]) for n, p in solved.items()}
    out_points = []
    for feature in points:
        node = feature["properties"]["id"]
        coords = list(to_lonlat(*position[node])) if node in position else feature["geometry"]["coordinates"]
        out_points.append({**feature, "geometry": {"type": "Point", "coordinates": coords}})
    lonlat = {f["properties"]["id"]: f["geometry"]["coordinates"] for f in out_points}
    out_edges = []
    for edge in edges:
        props = edge["properties"]
        a, b = props["from"], props["to"]
        if a in lonlat and b in lonlat:
            geometry = {"type": "LineString", "coordinates": [lonlat[a], lonlat[b]]}
            out_edges.append({**edge, "geometry": geometry})
        else:
            out_edges.append(edge)

    Path(dest).write_text(json.dumps({**data, "features": out_points + out_edges}))
    print(f"{name.replace('k', '').lower()}   objective {objective:.1f}, {len(live)} edges -> {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("src")
    parser.add_argument("dest")
    parser.add_argument("--time-limit", type=float, default=120.0)
    args = parser.parse_args()
    layout(args.src, args.dest, args.time_limit)
