import json
import math
import tempfile
from pathlib import Path

import mip_layout
import spacing

LINE_A = {"id": "lA", "label": "A", "color": "FF0000"}
LINE_B = {"id": "lB", "label": "B", "color": "0000FF"}


def graph():
    stations = [
        ("n0", 77.00, 13.0000),
        ("n1", 77.01, 13.0007),
        ("n2", 77.02, 12.9995),
        ("n3", 77.03, 13.0004),
        ("n4", 77.04, 13.0000),
        ("n5", 77.0205, 13.0060),
        ("n6", 77.0210, 13.0120),
    ]
    links = [
        ("e0", "n0", "n1", LINE_A),
        ("e1", "n1", "n2", LINE_A),
        ("e2", "n2", "n3", LINE_A),
        ("e3", "n3", "n4", LINE_A),
        ("e4", "n2", "n5", LINE_B),
        ("e5", "n5", "n6", LINE_B),
    ]
    features = []
    for nid, lon, lat in stations:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
            "properties": {"id": nid, "deg": "2", "deg_in": "2", "deg_out": "2",
                           "station_id": nid.replace("n", "s"), "station_label": nid.upper()},
        })
    lookup = {nid: [lon, lat] for nid, lon, lat in stations}
    for eid, a, b, line in links:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [lookup[a], lookup[b]]},
            "properties": {"id": eid, "from": a, "to": b, "lines": [dict(line)]},
        })
    return {"type": "FeatureCollection", "features": features}


def solve_to(path):
    src = Path(tempfile.mkstemp(suffix=".json")[1])
    src.write_text(json.dumps(graph()))
    mip_layout.layout(src, path, time_limit=60.0)
    src.unlink()
    return json.loads(Path(path).read_text())


def demo():
    dest = Path(tempfile.mkstemp(suffix=".json")[1])
    result = solve_to(dest)

    points = [f for f in result["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in result["features"] if f["geometry"]["type"] == "LineString"]
    to_xy, _ = spacing.projector([f["geometry"]["coordinates"] for f in points])
    place = {f["properties"]["id"]: to_xy(*f["geometry"]["coordinates"]) for f in points}

    for edge in edges:
        a, b = edge["properties"]["from"], edge["properties"]["to"]
        dx = place[b][0] - place[a][0]
        dy = place[b][1] - place[a][1]
        angle = math.degrees(math.atan2(dy, dx)) % 45.0
        off = min(angle, 45.0 - angle)
        assert off < 0.01, (edge["properties"]["id"], off)
        assert math.hypot(dx, dy) > 100.0, edge["properties"]["id"]

    ys = [place[f"n{i}"][1] for i in range(5)]
    assert max(ys) - min(ys) < 1.0, ys

    again = Path(tempfile.mkstemp(suffix=".json")[1])
    second = solve_to(again)
    assert json.dumps(result, sort_keys=True) == json.dumps(second, sort_keys=True)

    dest.unlink()
    again.unlink()
    print("test_mip: ok")


if __name__ == "__main__":
    demo()
