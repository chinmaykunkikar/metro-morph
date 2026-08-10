import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

import highspy

import cityconfig
import spacing

"""The Nöllenburg-Wolff layout stage (ADR-012), layout only (ADR-013).

Hard constraints: every edge takes one of the eight octilinear directions,
restricted to its geographic octant plus or minus one sector (the published
speedup, which also bounds relative-position drift to 45 degrees); a minimum
edge length per direction. Soft costs, minimized as a weighted sum: bends
along a line (the Beck discipline of ADR-011, weighted dominant), deviation
from the geographic octant, total edge length, which stands in for
uniformity the way the paper's R5 does, and diagonal length, surcharged at
the city's mip_diag_pen rate the way octi prices diagonal hops.

A config "mip_vertical" list names lines whose corridors are pinned upright,
the way the MMR artwork draws the Western line as one column. The pin is
soft: every direction stays available, but a pinned edge pays W_PIN for any
non-vertical choice, so the corridor stands upright wherever the network
allows and a pin can never make the model infeasible (a hard candidate
restriction did, through slot conflicts at the big interchanges). Pinned
edges whose true bearing is east-west pay nothing: a pinned line's genuine
crosstown jog stays a jog instead of being taxed into a fake vertical.

A config "mip_west_of" list of station pairs keeps the first strictly west
of the second, a fact of geography the model otherwise cannot see once a
pinned column removes its freedom to lean (Mumbai's island: the Western
column west of Central's anchors, or they cross on the plate). Pairs must
name stations that survive contraction; others are skipped with a note.
A config "mip_split" list names stations forced to survive contraction as
corner points. The auto-splitter only cuts corridors where geography turns;
it cannot see a topological bind, like Mumbai's Line 7 spine whose foot is
welded to a Western-column node, where the corridor needs one escape hop
before it can stand upright beside the column.

The general cure for phantom crossings stays the documented upgrade path:
iterative crossing cuts between re-solves.

One more soft cost keeps the gate honest: a skeleton edge stretching past
OVER_CAP times its floor pays W_OVER per extra unit. Total ink is the same
wherever a gap lands, and drift is cheapest when one hop absorbs it all, so
without this the solver dumps a whole inter-column gap onto a single edge
and verify's stray rule (6x a line's typical hop) rejects the plate.

The model is solved on the contracted skeleton (the paper's own speedup):
every degree-2 chain collapses to one edge, split only where the line set
changes or the geography genuinely turns past TURN_SPLIT. Interior stations
are re-inserted evenly along the solved segments afterwards, which is what
guarantees the Beck read: a through-station can never create a bend, and a
corridor is straight runs with corners only at real turns.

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
W_GEO = 0.5
W_PIN = 50.0
W_OVER = 4.0
OVER_CAP = 4.0
TURN_SPLIT = 35.0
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


def turn_degrees(place, a, b, c):
    va = (place[a][0] - place[b][0], place[a][1] - place[b][1])
    vc = (place[c][0] - place[b][0], place[c][1] - place[b][1])
    na, nc = math.hypot(*va), math.hypot(*vc)
    if na < 1e-9 or nc < 1e-9:
        return 0.0
    cosine = (va[0] * vc[0] + va[1] * vc[1]) / (na * nc)
    return 180.0 - math.degrees(math.acos(max(-1.0, min(1.0, cosine))))


def lineset(edge):
    return tuple(sorted(line["label"] for line in edge["properties"].get("lines", [])))


def contract(place, live, extra=frozenset()):
    """Collapse degree-2 runs into skeleton edges. A station survives when its
    degree is not 2, its two edges carry different line sets, the geography
    turns harder than TURN_SPLIT there (it becomes a legal bend point), or
    the config names it in mip_split."""
    incident = defaultdict(list)
    for edge in live:
        incident[edge["properties"]["from"]].append(edge)
        incident[edge["properties"]["to"]].append(edge)

    def other(edge, node):
        props = edge["properties"]
        return props["to"] if props["from"] == node else props["from"]

    kept = set()
    for node, edges in incident.items():
        if len(edges) != 2:
            kept.add(node)
            continue
        first, second = edges
        if lineset(first) != lineset(second):
            kept.add(node)
            continue
        if turn_degrees(place, other(first, node), node, other(second, node)) > TURN_SPLIT:
            kept.add(node)
    kept |= {n for n in extra if n in incident}
    segments = []
    seen = set()

    def walk_from(start):
        for edge in sorted(incident[start], key=lambda e: e["properties"]["id"]):
            if id(edge) in seen:
                continue
            chain = [start]
            walk = edge
            while True:
                seen.add(id(walk))
                nxt = other(walk, chain[-1])
                chain.append(nxt)
                if nxt in kept:
                    break
                follow = [e for e in incident[nxt] if id(e) not in seen]
                if not follow:
                    kept.add(nxt)
                    break
                walk = follow[0]
            segments.append({"chain": chain, "lines": edge["properties"]["lines"], "hops": len(chain) - 1})

    for start in sorted(kept):
        walk_from(start)
    for edge in sorted(live, key=lambda e: e["properties"]["id"]):
        if id(edge) not in seen:
            seed = min(edge["properties"]["from"], edge["properties"]["to"])
            kept.add(seed)
            walk_from(seed)

    split = []
    for segment in segments:
        chain = segment["chain"]
        if chain[0] == chain[-1] and len(chain) > 2:
            mid = len(chain) // 2
            kept.add(chain[mid])
            split.append({"chain": chain[:mid + 1], "lines": segment["lines"], "hops": mid})
            split.append({"chain": chain[mid:], "lines": segment["lines"], "hops": len(chain) - 1 - mid})
        else:
            split.append(segment)

    # A gradual sweep turns under TURN_SPLIT at every single station and
    # evades the per-station test, collapsing a curving line into one chord
    # and losing its corner. Walk each corridor accumulating signed bearing
    # change and split where the total crosses the threshold, so the corner
    # lands where the geography actually turns.
    refined = []
    queue = list(split)
    while queue:
        segment = queue.pop(0)
        chain = segment["chain"]
        cut = None
        total = 0.0
        for i in range(1, len(chain) - 1):
            before = (place[chain[i]][0] - place[chain[i - 1]][0], place[chain[i]][1] - place[chain[i - 1]][1])
            after = (place[chain[i + 1]][0] - place[chain[i]][0], place[chain[i + 1]][1] - place[chain[i]][1])
            step = math.degrees(math.atan2(
                before[0] * after[1] - before[1] * after[0],
                before[0] * after[0] + before[1] * after[1],
            ))
            total += step
            if abs(total) > TURN_SPLIT:
                cut = i
                break
        if cut is None:
            refined.append(segment)
            continue
        kept.add(chain[cut])
        queue.insert(0, {"chain": chain[cut:], "lines": segment["lines"], "hops": len(chain) - 1 - cut})
        queue.insert(0, {"chain": chain[:cut + 1], "lines": segment["lines"], "hops": cut})
    split = refined

    # Two corridors between the same pair of anchors would each demand their
    # own exact direction on one coordinate pair, which is unsatisfiable. A
    # hand map bows the second corridor out instead: split it at its most
    # bulged interior station, which becomes that corridor's own bend point.
    while True:
        by_pair = defaultdict(list)
        for segment in split:
            a, b = segment["chain"][0], segment["chain"][-1]
            by_pair[(min(a, b), max(a, b))].append(segment)
        clash = next(
            (s for pair in sorted(by_pair) for s in by_pair[pair][1:] if len(by_pair[pair]) > 1
             and len(s["chain"]) > 2),
            None,
        )
        if clash is None:
            break
        chain = clash["chain"]
        start, end = place[chain[0]], place[chain[-1]]
        dx, dy = end[0] - start[0], end[1] - start[1]
        run = math.hypot(dx, dy) or 1.0
        bulge = max(
            range(1, len(chain) - 1),
            key=lambda i: abs((place[chain[i]][0] - start[0]) * dy - (place[chain[i]][1] - start[1]) * dx) / run,
        )
        kept.add(chain[bulge])
        split.remove(clash)
        split.append({"chain": chain[:bulge + 1], "lines": clash["lines"], "hops": bulge})
        split.append({"chain": chain[bulge:], "lines": clash["lines"], "hops": len(chain) - 1 - bulge})
    return kept, split


def expand(place, solved, segments):
    position = dict(solved)
    for segment in segments:
        chain = segment["chain"]
        a, b = chain[0], chain[-1]
        if a not in solved or b not in solved:
            continue
        for i, node in enumerate(chain[1:-1], start=1):
            t = i / segment["hops"]
            position[node] = (solved[a][0] + (solved[b][0] - solved[a][0]) * t,
                              solved[a][1] + (solved[b][1] - solved[a][1]) * t)
    for node in place:
        position.setdefault(node, place[node])
    return position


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


def along_value(k, pa, pb):
    if k in (0, 1, 7):
        return pb[0] - pa[0]
    if k in (2, 3):
        return pb[1] - pa[1]
    if k in (4, 5):
        return pa[0] - pb[0]
    return pa[1] - pb[1]


def attempt(place, kept, segments, skeleton, span, lmin, geo_weight, diag_pen, vertical, west_of,
            time_limit, start):
    """One solve of the model. With geo_weight 0 there is no anchor and the
    problem is much easier; its solution seeds the anchored solve as a warm
    start (every variable's start value is derived from the rough anchor
    positions). Objective coefficients live on the variables so the model is
    complete before the start is injected."""
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("threads", 1)
    h.setOptionValue("random_seed", 0)
    h.setOptionValue("time_limit", float(time_limit))
    h.setOptionValue("mip_heuristic_effort", 0.5)

    bound = 1.5 * span
    cross_m = 2.0 * bound
    along_m = bound + lmin
    nodes = sorted(kept)
    at = start if start is not None else place
    warm = []

    def var(lb, ub, obj, value):
        v = h.addVariable(lb=lb, ub=ub, obj=obj)
        if start is not None:
            warm.append((v, value))
        return v

    def binary(obj, value):
        v = h.addBinary(obj=obj)
        if start is not None:
            warm.append((v, value))
        return v

    x = {n: var(0.0, bound, 0.0, at[n][0]) for n in nodes}
    y = {n: var(0.0, bound, 0.0, at[n][1]) for n in nodes}

    centroid = (sum(place[n][0] for n in nodes) / len(nodes),
                sum(place[n][1] for n in nodes) / len(nodes))
    root = min(nodes, key=lambda n: math.dist(place[n], centroid))
    h.addConstr(x[root] == place[root][0])
    h.addConstr(y[root] == place[root][1])

    for west, east in west_of:
        h.addConstr(x[west] + 0.5 * lmin <= x[east])

    if geo_weight > 0:
        for n in nodes:
            drift_x = var(0.0, bound, geo_weight / lmin, abs(at[n][0] - place[n][0]))
            drift_y = var(0.0, bound, geo_weight / lmin, abs(at[n][1] - place[n][1]))
            h.addConstr(drift_x >= x[n] - place[n][0])
            h.addConstr(drift_x >= place[n][0] - x[n])
            h.addConstr(drift_y >= y[n] - place[n][1])
            h.addConstr(drift_y >= place[n][1] - y[n])

    choice = []
    chosen = []
    for edge in skeleton:
        props = edge["properties"]
        a, b = props["from"], props["to"]
        home = octant(place[b][0] - place[a][0], place[b][1] - place[a][1])
        rough = octant(at[b][0] - at[a][0], at[b][1] - at[a][1])
        floor_scale = max(edge["hops"], 1)
        pinned = bool(vertical & {line["label"] for line in props.get("lines", [])})
        cands = {}
        for offset in (-1, 0, 1):
            k = (home + offset) % 8
            cost = W_DEV * abs(offset)
            if pinned and home % 4 != 0 and k % 4 != 2:
                cost += W_PIN
            cands[k] = binary(cost, 1.0 if k == rough else 0.0)
        pick = rough if rough in cands else home
        chosen.append(pick)
        for k, d in cands.items():
            cross, along, diagonal = axes(k, x[a], y[a], x[b], y[b])
            floor = floor_scale * (lmin / ROOT2 if diagonal else lmin)
            h.addConstr(cross <= cross_m * (1 - d))
            h.addConstr(cross >= -cross_m * (1 - d))
            h.addConstr(along >= floor - along_m * (1 - d))
        h.addConstr(sum(cands.values()) == 1)
        length = max(along_value(pick, at[a], at[b]), 0.0)
        extent = var(0.0, bound, W_LEN / lmin, length)
        for k, d in cands.items():
            _, along, _ = axes(k, x[a], y[a], x[b], y[b])
            h.addConstr(extent >= along - along_m * (1 - d))
        cap = OVER_CAP * floor_scale * lmin
        over = var(0.0, bound, W_OVER / lmin, max(0.0, length - cap))
        h.addConstr(over >= extent - cap)
        if diag_pen > 0:
            diagonal = var(0.0, bound, diag_pen * W_LEN / lmin, length if pick % 2 else 0.0)
            for k, d in cands.items():
                if k % 2:
                    _, along, _ = axes(k, x[a], y[a], x[b], y[b])
                    h.addConstr(diagonal >= along - along_m * (1 - d))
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

    for station, i, j in line_pairs(skeleton):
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
                active = 1.0 if (k1 == chosen[i] and k2 == chosen[j]) else 0.0
                p = var(0.0, 1.0, W_BEND * turn, active)
                h.addConstr(p >= d1 + d2 - 1)

    if warm:
        vector = [0.0] * (max(v.index for v, _ in warm) + 1)
        for v, value in warm:
            vector[v.index] = float(value)
        seed = highspy.HighsSolution()
        seed.col_value = vector
        h.setSolution(seed)
    h.solve()
    status = h.getModelStatus()
    anchors = {n: (h.val(x[n]), h.val(y[n])) for n in nodes}
    return status, anchors, h.getObjectiveValue()


def has_incumbent(status, anchors):
    name = str(status).split(".")[-1]
    if name == "kOptimal":
        return True
    return name == "kTimeLimit" and any(v != 0.0 for p in anchors.values() for v in p)


def solve(place, span, live, lmin, time_limit, diag_pen, vertical, west_of, split, by_label):
    kept, segments = contract(place, live, {by_label[s] for s in split if s in by_label})
    skeleton = [
        {"properties": {"id": f"seg{i}", "from": s["chain"][0], "to": s["chain"][-1],
                        "lines": s["lines"]}, "hops": s["hops"]}
        for i, s in enumerate(segments)
    ]

    ordered = []
    for west, east in west_of:
        a, b = by_label.get(west), by_label.get(east)
        if a in kept and b in kept:
            ordered.append((a, b))
        else:
            print(f"   west_of pair skipped ({west} < {east}): not both anchors")

    stage1 = min(120.0, time_limit / 3.0)
    status1, rough, _ = attempt(place, kept, segments, skeleton, span, lmin, 0.0, diag_pen, vertical,
                                ordered, stage1, None)
    start = rough if has_incumbent(status1, rough) else None

    remaining = max(time_limit - stage1, stage1)
    status, anchors, objective = attempt(place, kept, segments, skeleton, span, lmin, W_GEO, diag_pen,
                                         vertical, ordered, remaining, start)
    solved = expand(place, anchors, segments)
    note = "warm" if start is not None else "cold"
    return status, solved, objective, len(kept), len(skeleton), note


def layout(src, dest, time_limit, diag_pen=0.0, vertical=(), west_of=(), split=()):
    data, points, edges = read(src)
    place, to_lonlat, shift, span, live, lmin = build(points, edges)
    by_label = {}
    for f in points:
        by_label.setdefault(f["properties"]["station_label"], f["properties"]["id"])
    status, solved, objective, anchors, corridors, note = solve(
        place, span, live, lmin, time_limit, diag_pen, set(vertical), west_of, split, by_label)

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
    print(f"{name.replace('k', '').lower()}   objective {objective:.1f}, "
          f"{anchors} anchors / {corridors} corridors from {len(live)} edges ({note} start) -> {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("src")
    parser.add_argument("dest")
    parser.add_argument("--time-limit", type=float, default=120.0)
    parser.add_argument("--city", default="")
    args = parser.parse_args()
    diag_pen, pins, order, split = 0.0, (), (), ()
    if args.city:
        config = cityconfig.load(args.city)
        diag_pen = config["mip_diag_pen"]
        pins = config["mip_vertical"]
        order = config["mip_west_of"]
        split = config["mip_split"]
    layout(args.src, args.dest, args.time_limit, diag_pen, pins, order, split)
