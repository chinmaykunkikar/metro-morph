import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

"""Repairs a city graph at the factory door and never blocks (ADR-007). Every
change writes one manifest line: what changed, where, by which rule (ADR-008).
No code path may modify the graph silently.

Rules run in a fixed order so the output is deterministic: degenerate edges,
duplicate stations, missing names, disconnected line fragments, orphan nodes.
A bridged fragment is manufactured topology; the manifest is the disclosure."""

MERGE_M = 300.0
MIN_EDGE_M = 1.0


def projector(points):
    lat0 = statistics.fmean(p["geometry"]["coordinates"][1] for p in points)
    scale = math.cos(math.radians(lat0))

    def to_xy(lon, lat):
        return (lon * 111320.0 * scale, lat * 110540.0)

    return to_xy


def edge_length(feature, to_xy):
    coords = feature["geometry"]["coordinates"]
    return sum(
        math.dist(to_xy(*a), to_xy(*b)) for a, b in zip(coords, coords[1:])
    )


def drop_degenerate_edges(edges, to_xy, manifest):
    kept = []
    for edge in edges:
        props = edge["properties"]
        if props["from"] == props["to"]:
            manifest.append({"rule": "drop-self-loop", "detail": f"edge {props['id']} loops on {props['from']}"})
            continue
        span = edge_length(edge, to_xy)
        if span < MIN_EDGE_M:
            manifest.append({"rule": "drop-degenerate-edge",
                             "detail": f"edge {props['id']} ({props['from']}-{props['to']}) is {span:.1f} m"})
            continue
        kept.append(edge)
    return kept


def merge_duplicate_stations(points, to_xy, manifest):
    by_label = defaultdict(list)
    for point in points:
        label = point["properties"].get("station_label", "")
        if label:
            by_label[label].append(point)

    remap = {}
    dropped = set()
    for label, group in sorted(by_label.items()):
        group.sort(key=lambda p: p["properties"]["id"])
        keep = group[0]
        kx, ky = to_xy(*keep["geometry"]["coordinates"])
        for other in group[1:]:
            ox, oy = to_xy(*other["geometry"]["coordinates"])
            if math.dist((kx, ky), (ox, oy)) <= MERGE_M:
                remap[other["properties"]["id"]] = keep["properties"]["id"]
                dropped.add(other["properties"]["id"])
                manifest.append({"rule": "merge-duplicate-station",
                                 "detail": f"{label!r}: {other['properties']['id']} merged into {keep['properties']['id']}"})
    kept = [p for p in points if p["properties"]["id"] not in dropped]
    return kept, remap


def apply_remap(edges, remap, manifest):
    seen = {}
    for edge in edges:
        props = edge["properties"]
        a = remap.get(props["from"], props["from"])
        b = remap.get(props["to"], props["to"])
        if a == b:
            manifest.append({"rule": "drop-collapsed-edge",
                             "detail": f"edge {props['id']} collapsed onto {a} by a station merge"})
            continue
        pair = (min(a, b), max(a, b))
        rewired = {**edge, "properties": {**props, "from": a, "to": b}}
        if pair in seen:
            labels = {line["label"] for line in seen[pair]["properties"]["lines"]}
            extra = [line for line in props["lines"] if line["label"] not in labels]
            if extra:
                seen[pair]["properties"]["lines"] = seen[pair]["properties"]["lines"] + extra
            manifest.append({"rule": "fold-parallel-edge",
                             "detail": f"edge {props['id']} folded into {seen[pair]['properties']['id']}"})
            continue
        seen[pair] = rewired
    return [seen[pair] for pair in sorted(seen)]


def synthesize_names(points, manifest):
    named = []
    for point in points:
        props = point["properties"]
        if props.get("station_label"):
            named.append(point)
            continue
        label = f"Station {props['id']}"
        named.append({**point, "properties": {**props, "station_label": label}})
        manifest.append({"rule": "synthesize-name", "detail": f"{props['id']} had no name, now {label!r}"})
    return named


def components(nodes, pairs):
    parent = {n: n for n in nodes}

    def find(n):
        while parent[n] != n:
            parent[n] = parent[parent[n]]
            n = parent[n]
        return n

    for a, b in pairs:
        parent[find(a)] = find(b)
    groups = defaultdict(set)
    for n in nodes:
        groups[find(n)].add(n)
    return sorted(groups.values(), key=lambda g: (-len(g), min(g)))


def bridge_fragments(points, edges, to_xy, manifest):
    place = {p["properties"]["id"]: to_xy(*p["geometry"]["coordinates"]) for p in points}
    lonlat = {p["properties"]["id"]: p["geometry"]["coordinates"] for p in points}
    station = {p["properties"]["id"]: p["properties"]["station_label"] for p in points}
    on_line = defaultdict(list)
    line_info = {}
    for edge in edges:
        for line in edge["properties"]["lines"]:
            on_line[line["label"]].append((edge["properties"]["from"], edge["properties"]["to"]))
            line_info.setdefault(line["label"], line)

    bridges = []
    for label, pairs in sorted(on_line.items()):
        nodes = sorted({n for pair in pairs for n in pair})
        parts = components(nodes, pairs)
        main = parts[0]
        for fragment in parts[1:]:
            best = min(
                ((math.dist(place[a], place[b]), a, b) for a in sorted(fragment) for b in sorted(main)),
                key=lambda t: (t[0], t[1], t[2]),
            )
            span, a, b = best
            bridges.append({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": [lonlat[a], lonlat[b]]},
                "properties": {
                    "id": f"e-bridge-{len(bridges)}",
                    "from": min(a, b),
                    "to": max(a, b),
                    "lines": [line_info[label]],
                },
            })
            manifest.append({"rule": "bridge-fragment",
                             "stations": sorted((station[a], station[b])),
                             "detail": f"{label}: {len(fragment)} station(s) joined to the network "
                                       f"by a manufactured {span / 1000:.1f} km edge {a}-{b}"})
            main = main | fragment
    return edges + bridges


def drop_orphans(points, edges, manifest):
    degree = defaultdict(int)
    for edge in edges:
        degree[edge["properties"]["from"]] += 1
        degree[edge["properties"]["to"]] += 1
    kept = []
    for point in points:
        props = point["properties"]
        deg = degree[props["id"]]
        if deg == 0:
            manifest.append({"rule": "drop-orphan-station",
                             "detail": f"{props['id']} ({props.get('station_label', '?')!r}) has no edges"})
            continue
        kept.append({**point, "properties": {**props, "deg": str(deg), "deg_in": str(deg), "deg_out": str(deg)}})
    return kept


def repair(data):
    manifest = []
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in data["features"] if f["geometry"]["type"] == "LineString"]
    if not points:
        raise SystemExit("no station nodes to repair")
    to_xy = projector(points)

    edges = drop_degenerate_edges(edges, to_xy, manifest)
    points, remap = merge_duplicate_stations(points, to_xy, manifest)
    edges = apply_remap(edges, remap, manifest)
    points = synthesize_names(points, manifest)
    edges = bridge_fragments(points, edges, to_xy, manifest)
    points = drop_orphans(points, edges, manifest)

    edges = sorted(edges, key=lambda e: (e["properties"]["from"], e["properties"]["to"]))
    repaired = {**data, "features": points + edges}
    return repaired, manifest


def run(src, dest, manifest_path):
    data = json.loads(Path(src).read_text())
    repaired, manifest = repair(data)
    Path(dest).write_text(json.dumps(repaired))
    Path(manifest_path).write_text(json.dumps(manifest, indent=2))
    if manifest:
        print(f"{len(manifest)} repair(s) -> {dest}")
        for entry in manifest:
            print(f"   {entry['rule']}: {entry['detail']}")
    else:
        print(f"clean, no repairs -> {dest}")


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2], sys.argv[3])
