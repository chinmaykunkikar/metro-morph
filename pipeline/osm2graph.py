import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "out"

LINE_COLORS = {
    "Purple Line": "AA55A1",
    "Green Line": "56B148",
    "Yellow Line": "F8D731",
}

MERGE_RADIUS_M = 1500
SUSPECT_RADIUS_M = 300
NAME_NOISE = re.compile(r"\b(metro|station|railway)\b", re.IGNORECASE)


def line_key(name):
    return name.split("(")[0].strip()


def norm_name(name):
    cleaned = re.sub(r"\([^)]*\)", " ", name)
    cleaned = NAME_NOISE.sub(" ", cleaned)
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned.lower())
    return " ".join(cleaned.split())


def make_projector(lat0):
    scale = math.cos(math.radians(lat0))

    def to_xy(lon, lat):
        return (lon * 111320.0 * scale, lat * 110540.0)

    return to_xy


def cumulative(points, to_xy):
    cum = [0.0]
    for a, b in zip(points, points[1:]):
        ax, ay = to_xy(*a)
        bx, by = to_xy(*b)
        cum.append(cum[-1] + math.hypot(bx - ax, by - ay))
    return cum


def stitch(ways):
    if not ways:
        raise ValueError("relation has no way members with geometry")
    chains = [[(g["lon"], g["lat"]) for g in w["geometry"]] for w in ways if w.get("geometry")]
    if not chains:
        raise ValueError("no way member carried geometry (re-fetch with 'out geom')")

    merged = chains.pop(0)
    while chains:
        tail, head = merged[-1], merged[0]
        best, action, gap = None, None, float("inf")
        for i, chain in enumerate(chains):
            for dist, idx, act in (
                (_gap(tail, chain[0]), i, "append"),
                (_gap(tail, chain[-1]), i, "append_rev"),
                (_gap(head, chain[-1]), i, "prepend"),
                (_gap(head, chain[0]), i, "prepend_rev"),
            ):
                if dist < gap:
                    best, action, gap = idx, act, dist
        chain = chains.pop(best)
        if action == "append":
            merged += chain[1:] if gap == 0 else chain
        elif action == "append_rev":
            rev = chain[::-1]
            merged += rev[1:] if gap == 0 else rev
        elif action == "prepend":
            merged = (chain[:-1] if gap == 0 else chain) + merged
        else:
            rev = chain[::-1]
            merged = (rev[:-1] if gap == 0 else rev) + merged
    return merged


def _gap(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def project(points, cum, to_xy, target):
    tx, ty = to_xy(*target)
    best = (float("inf"), 0.0, target)
    for i, (a, b) in enumerate(zip(points, points[1:])):
        ax, ay = to_xy(*a)
        bx, by = to_xy(*b)
        dx, dy = bx - ax, by - ay
        seg = dx * dx + dy * dy
        t = 0.0 if seg == 0 else max(0.0, min(1.0, ((tx - ax) * dx + (ty - ay) * dy) / seg))
        px, py = ax + t * dx, ay + t * dy
        d = math.hypot(tx - px, ty - py)
        if d < best[0]:
            along = cum[i] + t * math.hypot(dx, dy)
            lon = a[0] + t * (b[0] - a[0])
            lat = a[1] + t * (b[1] - a[1])
            best = (d, along, (lon, lat))
    return best


def slice_poly(points, cum, start, end, p_start, p_end):
    if start > end:
        start, end = end, start
        p_start, p_end = p_end, p_start
    out = [p_start]
    for i, point in enumerate(points):
        if start < cum[i] < end:
            out.append(point)
    out.append(p_end)
    deduped = [out[0]]
    for point in out[1:]:
        if point != deduped[-1]:
            deduped.append(point)
    return deduped if len(deduped) > 1 else [p_start, p_end]


def pick_variants(relations):
    best = {}
    for rel in relations:
        name = rel["tags"].get("name", "")
        key = line_key(name)
        if key not in LINE_COLORS:
            continue
        stops = [m for m in rel.get("members", []) if m["type"] == "node" and m.get("role", "").startswith("stop")]
        current = best.get(key)
        if current is None or len(stops) > len(current[1]):
            best[key] = (rel, stops)
        elif len(stops) == len(current[1]) and rel["id"] < current[0]["id"]:
            best[key] = (rel, stops)
    return best


def build(city):
    src = RAW / f"{city}.json"
    if not src.exists():
        raise SystemExit(f"missing {src}; run fetch_osm.py {city} first")
    elements = json.loads(src.read_text())["elements"]
    relations = [e for e in elements if e["type"] == "relation"]
    node_tags = {e["id"]: e.get("tags", {}) for e in elements if e["type"] == "node"}
    variants = pick_variants(relations)
    if not variants:
        raise SystemExit(f"no relations matched LINE_COLORS for {city}")

    all_lats = [m["lat"] for rel, stops in variants.values() for m in stops]
    to_xy = make_projector(sum(all_lats) / len(all_lats))

    stations = []
    by_norm = {}
    sequences = {}

    for key, (rel, stops) in sorted(variants.items()):
        points = stitch([m for m in rel.get("members", []) if m["type"] == "way"])
        cum = cumulative(points, to_xy)
        placed = []
        for stop in stops:
            name = node_tags.get(stop["ref"], {}).get("name") or f"node {stop['ref']}"
            offset, along, snapped = project(points, cum, to_xy, (stop["lon"], stop["lat"]))
            placed.append({"name": name, "along": along, "pos": snapped, "offset": offset, "ref": stop["ref"]})
        placed.sort(key=lambda s: s["along"])

        seq = []
        for entry in placed:
            nkey = norm_name(entry["name"])
            existing = by_norm.get(nkey)
            if existing is not None and _metres(to_xy, stations[existing]["pos"], entry["pos"]) <= MERGE_RADIUS_M:
                station = stations[existing]
                station["lines"].add(key)
                seq.append(existing)
                continue
            idx = len(stations)
            stations.append({"name": entry["name"], "pos": entry["pos"], "lines": {key}, "ref": entry["ref"]})
            by_norm[nkey] = idx
            seq.append(idx)
        sequences[key] = {"seq": seq, "points": points, "cum": cum, "placed": placed}

    edges = {}
    for key, data in sorted(sequences.items()):
        color = LINE_COLORS[key]
        placed = data["placed"]
        for i, (a, b) in enumerate(zip(data["seq"], data["seq"][1:])):
            if a == b:
                continue
            pair = (min(a, b), max(a, b))
            geom = slice_poly(
                data["points"], data["cum"],
                placed[i]["along"], placed[i + 1]["along"],
                placed[i]["pos"], placed[i + 1]["pos"],
            )
            if pair not in edges:
                edges[pair] = {"geom": geom if pair[0] == a else geom[::-1], "lines": {}}
            edges[pair]["lines"][key] = color

    degree = {}
    for a, b in edges:
        degree[a] = degree.get(a, 0) + 1
        degree[b] = degree.get(b, 0) + 1

    features = []
    for idx, station in enumerate(stations):
        deg = degree.get(idx, 0)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [station["pos"][0], station["pos"][1]]},
            "properties": {
                "id": f"n{idx}",
                "deg": str(deg),
                "deg_in": str(deg),
                "deg_out": str(deg),
                "station_id": f"s{idx}",
                "station_label": station["name"],
            },
        })
    for eid, (pair, data) in enumerate(sorted(edges.items())):
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [[x, y] for x, y in data["geom"]]},
            "properties": {
                "id": f"e{eid}",
                "from": f"n{pair[0]}",
                "to": f"n{pair[1]}",
                "lines": [
                    {"id": f"l{name.replace(' ', '_')}", "label": name.replace(" Line", ""), "color": color}
                    for name, color in sorted(data["lines"].items())
                ],
            },
        })

    OUT.mkdir(parents=True, exist_ok=True)
    dest = OUT / f"{city}-graph.json"
    dest.write_text(json.dumps({"type": "FeatureCollection", "features": features}))

    interchanges = [s for s in stations if len(s["lines"]) > 1]
    worst = max((p["offset"] for d in sequences.values() for p in d["placed"]), default=0)
    print(f"{city}: {len(stations)} stations, {len(edges)} edges, {len(interchanges)} interchanges -> {dest}")
    for station in interchanges:
        print(f"   interchange: {station['name']}  {sorted(station['lines'])}")
    print(f"   worst stop->alignment snap distance: {worst:.0f} m")
    _warn_suspects(stations, to_xy)
    return dest


def _metres(to_xy, a, b):
    ax, ay = to_xy(*a)
    bx, by = to_xy(*b)
    return math.hypot(bx - ax, by - ay)


def _warn_suspects(stations, to_xy):
    for i, a in enumerate(stations):
        for b in stations[i + 1:]:
            if a["lines"] & b["lines"]:
                continue
            if _metres(to_xy, a["pos"], b["pos"]) <= SUSPECT_RADIUS_M:
                print(f"   WARN possible unmerged interchange: {a['name']!r} / {b['name']!r}")


if __name__ == "__main__":
    for city in sys.argv[1:] or ["bengaluru"]:
        build(city)
