import json
import math
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import spacing
from verify import crosses

"""The scoring gate, rank-only (ADR-002, ADR-009). Computes a score vector per
layout against its geographic frame, and a weighted total for ranking
candidates. It blocks nothing: the ship threshold arrives only once the
judgment store holds enough of the designer's verdicts to place it.

The weights favour what the evidence says matters most (Roberts, via the Wu
survey), refit against the judgment store on 2026-08-11 (8 verdicts across
three cities): the designer's recorded preferences rank relative-position
correctness (flips) level with simple trajectories, above pitch uniformity.
Flips normalize per shared station, because the raw count grows with network
size and the old fixed cap of 20 saturated on every big city, hiding exactly
the wrong-side-of-each-other failures the designer flags first. Crossings are
phantom crossings: edge pairs that cross on the plate but not in geography,
which is how two parallel corridors braiding around each other gets counted.
Stations are matched between frames by station_id, which survives every
stage."""

WEIGHTS = {
    "bendiness": 40.0,
    "flips": 40.0,
    "crossings": 15.0,
    "angular_resolution": 15.0,
    "pitch_ratio": 6.0,
    "displacement": 10.0,
}

FLIPS_PER_STATION_CAP = 5.0

NEAR_SHARE = 0.15
AXIS_SHARE = 0.2

JUDGMENTS = Path(__file__).resolve().parent.parent / "data" / "judgments.jsonl"


def frame(path):
    data = json.loads(Path(path).read_text())
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"
              and f["properties"].get("station_id")]
    to_xy, _ = spacing.projector([f["geometry"]["coordinates"] for f in points])
    place = {f["properties"]["station_id"]: to_xy(*f["geometry"]["coordinates"]) for f in points}
    on_line = defaultdict(list)
    node_ids = {f["properties"]["id"]: f["properties"]["station_id"] for f in points}
    chords = set()
    for f in data["features"]:
        if f["geometry"]["type"] != "LineString":
            continue
        a = node_ids.get(f["properties"]["from"])
        b = node_ids.get(f["properties"]["to"])
        if a is None or b is None:
            continue
        chords.add((min(a, b), max(a, b)))
        for line in f["properties"].get("lines", []):
            on_line[line["label"]].append((a, b))
    return place, on_line, sorted(chords)


def turn_angles(place, on_line):
    angles = []
    for label, pairs in sorted(on_line.items()):
        adjacent = defaultdict(list)
        for a, b in pairs:
            adjacent[a].append(b)
            adjacent[b].append(a)
        for node, nbrs in sorted(adjacent.items()):
            if len(nbrs) != 2 or node not in place:
                continue
            u, w = nbrs
            if u not in place or w not in place:
                continue
            va = (place[u][0] - place[node][0], place[u][1] - place[node][1])
            vb = (place[w][0] - place[node][0], place[w][1] - place[node][1])
            na, nb = math.hypot(*va), math.hypot(*vb)
            if na < 1e-9 or nb < 1e-9:
                continue
            cosine = (va[0] * vb[0] + va[1] * vb[1]) / (na * nb)
            angles.append(180.0 - math.degrees(math.acos(max(-1.0, min(1.0, cosine)))))
    return angles


def interchange_resolution(place, on_line):
    adjacent = defaultdict(set)
    for pairs in on_line.values():
        for a, b in pairs:
            adjacent[a].add(b)
            adjacent[b].add(a)
    shares = []
    for node, nbrs in sorted(adjacent.items()):
        if len(nbrs) < 3 or node not in place:
            continue
        headings = sorted(
            math.atan2(place[n][1] - place[node][1], place[n][0] - place[node][0])
            for n in nbrs if n in place
        )
        if len(headings) < 3:
            continue
        gaps = [b - a for a, b in zip(headings, headings[1:])]
        gaps.append(2 * math.pi - (headings[-1] - headings[0]))
        ideal = 2 * math.pi / len(headings)
        shares.append(min(gaps) / ideal)
    return shares


def pitch_ratio(place, on_line):
    worst = 1.0
    for label, pairs in sorted(on_line.items()):
        spans = sorted(math.dist(place[a], place[b]) for a, b in pairs
                       if a in place and b in place)
        if len(spans) < 3:
            continue
        low = max(spans[int(0.1 * (len(spans) - 1))], 1e-9)
        worst = max(worst, spans[int(0.9 * (len(spans) - 1))] / low)
    return worst


def flips(geo, layout):
    shared = sorted(set(geo) & set(layout))
    if not shared:
        return 0
    cx = sum(geo[s][0] for s in shared) / len(shared)
    cy = sum(geo[s][1] for s in shared) / len(shared)
    span = max(math.dist((cx, cy), geo[s]) for s in shared) or 1.0
    near = NEAR_SHARE * 2 * span
    count = 0
    for i, a in enumerate(shared):
        for b in shared[i + 1:]:
            gdx = geo[b][0] - geo[a][0]
            gdy = geo[b][1] - geo[a][1]
            dist = math.hypot(gdx, gdy)
            if dist > near or dist < 1e-9:
                continue
            ldx = layout[b][0] - layout[a][0]
            ldy = layout[b][1] - layout[a][1]
            if abs(gdx) > AXIS_SHARE * dist and gdx * ldx < 0:
                count += 1
            elif abs(gdy) > AXIS_SHARE * dist and gdy * ldy < 0:
                count += 1
    return count


def phantom_crossings(geo, layout, chords):
    live = [(a, b) for a, b in chords if a in geo and b in geo and a in layout and b in layout]
    count = 0
    for i, (a, b) in enumerate(live):
        for c, d in live[i + 1:]:
            if {a, b} & {c, d}:
                continue
            if crosses(layout[a], layout[b], layout[c], layout[d]) and not crosses(geo[a], geo[b], geo[c], geo[d]):
                count += 1
    return count


def displacement(geo, layout):
    shared = sorted(set(geo) & set(layout))
    if not shared:
        return 0.0
    cx = sum(geo[s][0] for s in shared) / len(shared)
    cy = sum(geo[s][1] for s in shared) / len(shared)
    span = max(math.dist((cx, cy), geo[s]) for s in shared) or 1.0
    lx = sum(layout[s][0] for s in shared) / len(shared)
    ly = sum(layout[s][1] for s in shared) / len(shared)
    moved = [math.dist((geo[s][0] - cx, geo[s][1] - cy),
                       (layout[s][0] - lx, layout[s][1] - ly)) for s in shared]
    return sum(moved) / len(moved) / span


def score(geo_path, layout_path):
    geo, _, _ = frame(geo_path)
    place, on_line, chords = frame(layout_path)
    angles = turn_angles(place, on_line)
    resolution = interchange_resolution(place, on_line)
    vector = {
        "bendiness": round(sum(angles) / len(angles), 2) if angles else 0.0,
        "flips": flips(geo, place),
        "crossings": phantom_crossings(geo, place, chords),
        "angular_resolution": round(sum(resolution) / len(resolution), 3) if resolution else 1.0,
        "pitch_ratio": round(pitch_ratio(place, on_line), 2),
        "displacement": round(displacement(geo, place), 4),
    }
    shared = max(len(set(geo) & set(place)), 1)
    total = (
        WEIGHTS["bendiness"] * min(vector["bendiness"] / 45.0, 1.0)
        + WEIGHTS["flips"] * min(vector["flips"] / shared / FLIPS_PER_STATION_CAP, 1.0)
        + WEIGHTS["crossings"] * min(vector["crossings"] / 10.0, 1.0)
        + WEIGHTS["angular_resolution"] * (1.0 - vector["angular_resolution"])
        + WEIGHTS["pitch_ratio"] * min((vector["pitch_ratio"] - 1.0) / 5.0, 1.0)
        + WEIGHTS["displacement"] * min(vector["displacement"] / 0.5, 1.0)
    )
    return {**vector, "penalty": round(total, 2)}


def record(city, style, verdict, geo_path, layout_path):
    entry = {
        "city": city,
        "style": style,
        "verdict": verdict,
        "scores": score(geo_path, layout_path),
        "date": date.today().isoformat(),
    }
    with JUDGMENTS.open("a") as handle:
        handle.write(json.dumps(entry) + "\n")
    return entry


if __name__ == "__main__":
    if sys.argv[1] == "--record":
        print(json.dumps(record(*sys.argv[2:7]), indent=2))
    else:
        result = score(sys.argv[1], sys.argv[2])
        print(json.dumps(result))
