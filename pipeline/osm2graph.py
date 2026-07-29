import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "out"

CITY_LINES = {
    "bengaluru": {
        "Purple Line": "AA55A1",
        "Green Line": "56B148",
        "Yellow Line": "F8D731",
    },
    # DMRC publishes no hex values, and the two machine-readable sources agree on a
    # set of CSS-named approximations (Tomato, RoyalBlue, DarkOrange). Taken as-is
    # because hue is the only part that survives: inkPlate re-levels every line's
    # lightness into one band and scales chroma, so the difference between these and
    # the print inks lands under the treatment. The one disagreement is Green, where
    # the module says LightSeaGreen and the route relations say #008000; the line is
    # called Green, so the relations win.
    "delhi": {
        "Red Line": "FF4040",
        "Yellow Line": "FFDF00",
        "Blue Line": "4169E1",
        "Green Line": "008000",
        "Violet Line": "553592",
        "Pink Line": "FC8EAC",
        "Magenta Line": "CC338B",
        "Grey Line": "838996",
        "Airport Express Line": "FF8C00",
    },
    # Mumbai colours follow the MMR Rail Map artwork, not OSM. OSM tags Western
    # yellow (#EBCF1F) and the raw pipeline had orange for Western, red for Central
    # and navy for Harbour — a palette no rider sees on the platform. The MMR
    # printed map uses green / orange / red for the three suburban lines, cyan for
    # Trans-Harbour (aliased into Harbour anyway), grey for Vasai and magenta for
    # Nerul-Uran, all of which are far more distinguishable in the ortholinear
    # frame where Western and Central run parallel down the island.
    "mumbai": {
        "Western Line": "009D4B",
        "Central Line": "F37021",
        "Harbour Line": "ED1C24",
        "Trans-Harbour Line": "00B7EF",
        "Vasai Road-Diva Line": "808080",
        "Nerul-Uran line": "EC008C",
        "Green Line": "00A650",
        "Line 1": "00A0E3",
        "Line 2": "F5C518",
        "Line 2B": "F5C518",
        "Line 3": "00B7C2",
        "Line 7": "E31E24",
        "Line 9": "E31E24",
    },
}

# Navi Mumbai Metro is a different operator and the monorail a different mode,
# so neither belongs on Mumbai's plate. The override below stays: OSM calls Navi
# Mumbai's line "Line 1" too, and without the rename it would merge into
# Mumbai's Line 1 instead of falling outside CITY_LINES and being dropped.
CORRIDOR_OVERRIDES = {
    "mumbai": {
        ("Line 1", "#77248B"): "Navi Mumbai Line 1",
    },
}

MONORAIL: dict[str, dict] = {}

# Routes the operator numbers and paints as one line. Folded together here rather
# than at render time so loom and octi see one corridor instead of two running
# alongside for their whole length, which is a materially easier layout problem.
ALIASES = {
    "mumbai": {
        "Trans-Harbour Line": "Harbour Line",
        "Line 2B": "Line 2",
        "Line 9": "Line 7",
    },
}

MERGE_RADIUS_M = 1500
TIGHT_RADIUS_M = 150
SUSPECT_RADIUS_M = 300
NAME_NOISE = re.compile(r"\b(metro|station|railway)\b", re.IGNORECASE)


def corridor_key(city, tags):
    name = tags.get("name", "")
    base = name.split("(")[0].split(":")[0].strip()
    base = base.replace("–", "-").replace("—", "-")
    override = CORRIDOR_OVERRIDES.get(city, {}).get((base, tags.get("colour", "")))
    base = override or base
    return ALIASES.get(city, {}).get(base, base)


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


def _gap(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def stitch(ways):
    chains = [[(g["lon"], g["lat"]) for g in w["geometry"]] for w in ways if w.get("geometry")]
    if not chains:
        raise ValueError("no way carried geometry (re-fetch with 'out geom')")

    merged = chains.pop(0)
    while chains:
        tail, head = merged[-1], merged[0]
        best, action, gap = None, None, float("inf")
        for i, chain in enumerate(chains):
            for dist, act in (
                (_gap(tail, chain[0]), "append"),
                (_gap(tail, chain[-1]), "append_rev"),
                (_gap(head, chain[-1]), "prepend"),
                (_gap(head, chain[0]), "prepend_rev"),
            ):
                if dist < gap:
                    best, action, gap = i, act, dist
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
            best = (d, along, (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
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


def polyline_length(points, to_xy):
    total = 0.0
    for a, b in zip(points, points[1:]):
        ax, ay = to_xy(*a)
        bx, by = to_xy(*b)
        total += math.hypot(bx - ax, by - ay)
    return total


def prune_shortcuts(edges):
    """Drop any edge whose endpoints are already connected by another path on the
    same corridor. Fast suburban variants skip stations, producing chords that
    would otherwise be drawn straight through the stations they bypass."""
    kept = dict(edges)
    dropped = []
    for key in sorted(edges, key=lambda k: -edges[k]["length"]):
        if key not in kept:
            continue
        a, b = key
        adj = {}
        for x, y in kept:
            if (x, y) == key:
                continue
            adj.setdefault(x, []).append(y)
            adj.setdefault(y, []).append(x)
        seen, stack, found = {a}, [a], False
        while stack and not found:
            cur = stack.pop()
            if cur == b:
                found = True
                break
            for nxt in adj.get(cur, []):
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        if found:
            del kept[key]
            dropped.append(key)
    return kept, dropped


class Registry:
    def __init__(self, to_xy):
        self.to_xy = to_xy
        self.stations = []
        self.by_norm = {}

    def add(self, name, pos, corridor):
        key = norm_name(name)
        existing = self.by_norm.get(key)
        if existing is not None and self.metres(self.stations[existing]["pos"], pos) <= MERGE_RADIUS_M:
            self.stations[existing]["lines"].add(corridor)
            return existing

        near = self.nearest(pos)
        if near is not None:
            self.stations[near]["lines"].add(corridor)
            self.by_norm.setdefault(key, near)
            return near

        idx = len(self.stations)
        self.stations.append({"name": name, "pos": pos, "lines": {corridor}})
        self.by_norm[key] = idx
        return idx

    def nearest(self, pos):
        best, best_d = None, TIGHT_RADIUS_M
        for i, station in enumerate(self.stations):
            d = self.metres(station["pos"], pos)
            if d <= best_d:
                best, best_d = i, d
        return best

    def metres(self, a, b):
        ax, ay = self.to_xy(*a)
        bx, by = self.to_xy(*b)
        return math.hypot(bx - ax, by - ay)


def collect_variants(city, elements):
    relations = [e for e in elements if e["type"] == "relation"]
    node_tags = {e["id"]: e.get("tags", {}) for e in elements if e["type"] == "node"}
    known = CITY_LINES[city]

    variants = {}
    status = {}
    modes = {}
    skipped = set()
    for rel in relations:
        key = corridor_key(city, rel["tags"])
        if key not in known:
            skipped.add(key)
            continue
        under_construction = "construction" in rel["tags"]
        status[key] = status.get(key, True) and under_construction
        # Kept because station spacing is a property of the mode, and spacing.py
        # levels each mode's pitch separately: a suburban line stops every two
        # kilometres and a metro line every one, and the printed map draws metro
        # ticks visibly closer together rather than levelling all of them together.
        modes[key] = "metro" if rel["tags"].get("route") == "subway" else "suburban"
        stops = []
        for m in rel.get("members", []):
            if m["type"] != "node" or not m.get("role", "").startswith("stop"):
                continue
            name = node_tags.get(m["ref"], {}).get("name")
            if name:
                stops.append({"name": name, "pos": (m["lon"], m["lat"])})
        ways = [m for m in rel.get("members", []) if m["type"] == "way" and m.get("geometry")]
        if len(stops) >= 2 and ways:
            variants.setdefault(key, []).append({"stops": stops, "ways": ways})

    mono = MONORAIL.get(city)
    if mono:
        st_k, st_v = mono["station_tag"]
        wy_k, wy_v = mono["way_tag"]
        stops = [
            {"name": e["tags"]["name"], "pos": (e["lon"], e["lat"])}
            for e in elements
            if e["type"] == "node" and e.get("tags", {}).get(st_k) == st_v and e.get("tags", {}).get("name")
        ]
        ways = [e for e in elements if e["type"] == "way" and e.get("tags", {}).get(wy_k) == wy_v and e.get("geometry")]
        if len(stops) >= 2 and ways:
            variants.setdefault(mono["corridor"], []).append({"stops": stops, "ways": ways})
            status[mono["corridor"]] = False
            modes[mono["corridor"]] = "metro"
            print(f"   synthesised {mono['corridor']} from {len(stops)} stations / {len(ways)} ways")

    if skipped:
        print(f"   skipped {len(skipped)} unlisted routes: {', '.join(sorted(skipped)[:6])}")
    return variants, {k: ("construction" if v else "operational") for k, v in status.items()}, modes


def build(city):
    src = RAW / f"{city}.json"
    if not src.exists():
        raise SystemExit(f"missing {src}; run fetch_osm.py {city} first")
    if city not in CITY_LINES:
        raise SystemExit(f"no line colour table for {city}")

    elements = json.loads(src.read_text())["elements"]
    variants, status, modes = collect_variants(city, elements)
    if not variants:
        raise SystemExit(f"no usable routes for {city}")

    # A corridor nothing draws must not be laid out either. The stamp renders
    # operational lines only, and Mumbai's Green Line put 31 stations and 32 edges
    # into the graph that were placed, routed, and then discarded — while their
    # presence raised Vikhroli and Bhandup to degree 4, which anchored them, which
    # cut the Central Line's Ghatkopar to Thane run into three fragments that each
    # got their own elbow and drew as a staircase. octi was also spending grid cells
    # and congestion budget on them.
    shelved = sorted(c for c in variants if status.get(c, "operational") != "operational")
    for corridor in shelved:
        del variants[corridor]
    if shelved:
        print(f"   shelved {len(shelved)} non-operational corridor(s): {', '.join(shelved)}")
    if not variants:
        raise SystemExit(f"no operational routes for {city}")

    lats = [s["pos"][1] for group in variants.values() for v in group for s in v["stops"]]
    to_xy = make_projector(sum(lats) / len(lats))
    registry = Registry(to_xy)

    corridor_edges = {}
    for corridor, group in sorted(variants.items()):
        edges = {}
        for variant in group:
            points = stitch(variant["ways"])
            cum = cumulative(points, to_xy)
            placed = []
            for stop in variant["stops"]:
                _, along, snapped = project(points, cum, to_xy, stop["pos"])
                placed.append({"name": stop["name"], "along": along, "pos": snapped})
            placed.sort(key=lambda s: s["along"])
            seq = [registry.add(p["name"], p["pos"], corridor) for p in placed]
            for i, (a, b) in enumerate(zip(seq, seq[1:])):
                if a == b:
                    continue
                geom = slice_poly(points, cum, placed[i]["along"], placed[i + 1]["along"],
                                  placed[i]["pos"], placed[i + 1]["pos"])
                pair = (min(a, b), max(a, b))
                if pair[0] != a:
                    geom = geom[::-1]
                length = polyline_length(geom, to_xy)
                if pair not in edges or length < edges[pair]["length"]:
                    edges[pair] = {"geom": geom, "length": length}
        kept, dropped = prune_shortcuts(edges)
        if dropped:
            print(f"   {corridor}: pruned {len(dropped)} shortcut edge(s) from fast/express variants")
        corridor_edges[corridor] = kept

    merged = {}
    for corridor, edges in corridor_edges.items():
        color = CITY_LINES[city][corridor]
        for pair, data in edges.items():
            slot = merged.setdefault(pair, {"geom": data["geom"], "lines": {}})
            slot["lines"][corridor] = color

    degree = {}
    for a, b in merged:
        degree[a] = degree.get(a, 0) + 1
        degree[b] = degree.get(b, 0) + 1

    features = []
    for idx, station in enumerate(registry.stations):
        deg = degree.get(idx, 0)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": list(station["pos"])},
            "properties": {
                "id": f"n{idx}",
                "deg": str(deg),
                "deg_in": str(deg),
                "deg_out": str(deg),
                "station_id": f"s{idx}",
                "station_label": station["name"],
            },
        })
    for eid, (pair, data) in enumerate(sorted(merged.items())):
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [list(c) for c in data["geom"]]},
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

    manifest = {
        corridor: {
            "color": f"#{CITY_LINES[city][corridor]}",
            "status": status.get(corridor, "operational"),
            "mode": modes.get(corridor, "metro"),
            "stations": sum(1 for s in registry.stations if corridor in s["lines"]),
        }
        for corridor in sorted(corridor_edges)
    }
    (OUT / f"{city}-lines.json").write_text(json.dumps(manifest, indent=2))

    orphans = [i for i in range(len(registry.stations)) if degree.get(i, 0) == 0]
    interchanges = [s for s in registry.stations if len(s["lines"]) > 1]
    shared = sum(1 for d in merged.values() if len(d["lines"]) > 1)
    print(f"{city}: {len(registry.stations)} stations, {len(merged)} edges, "
          f"{len(interchanges)} interchanges, {shared} shared-corridor edges -> {dest}")
    if orphans:
        print(f"   WARN {len(orphans)} station(s) with no edges")
    for station in sorted(interchanges, key=lambda s: -len(s["lines"]))[:12]:
        print(f"   interchange: {station['name'][:44]}  {sorted(station['lines'])}")
    _warn_suspects(registry)
    return dest


def _warn_suspects(registry):
    hits = 0
    for i, a in enumerate(registry.stations):
        for b in registry.stations[i + 1:]:
            if a["lines"] & b["lines"]:
                continue
            if registry.metres(a["pos"], b["pos"]) <= SUSPECT_RADIUS_M:
                if hits < 8:
                    print(f"   WARN possible unmerged interchange: {a['name'][:32]!r} / {b['name'][:32]!r}")
                hits += 1
    if hits > 8:
        print(f"   ... and {hits - 8} more proximity warnings")


if __name__ == "__main__":
    for city in sys.argv[1:] or ["bengaluru"]:
        build(city)
