import json
import tempfile
from pathlib import Path

from score import score

LINE = {"id": "lTest", "label": "Test", "color": "FF0000"}


def graph(positions):
    features = []
    for i, (lon, lat) in enumerate(positions):
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
            "properties": {"id": f"n{i}", "deg": "2", "deg_in": "2", "deg_out": "2",
                           "station_id": f"s{i}", "station_label": f"S{i}"},
        })
    for i in range(len(positions) - 1):
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString",
                         "coordinates": [list(positions[i]), list(positions[i + 1])]},
            "properties": {"id": f"e{i}", "from": f"n{i}", "to": f"n{i + 1}",
                           "lines": [dict(LINE)]},
        })
    return {"type": "FeatureCollection", "features": features}


def write(data):
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
    json.dump(data, handle)
    handle.close()
    return handle.name


def demo():
    geo = [(77.00 + 0.01 * i, 13.0) for i in range(6)]
    straight = write(graph(geo))
    zigzag = write(graph([(lon, lat + (0.004 if i % 2 else -0.004)) for i, (lon, lat) in enumerate(geo)]))

    base = score(straight, straight)
    bent = score(straight, zigzag)
    assert base["bendiness"] < 1e-6, base
    assert bent["bendiness"] > 30, bent
    assert base["penalty"] < bent["penalty"], (base, bent)
    assert base["flips"] == 0, base
    assert base["crossings"] == 0, base

    for name in (straight, zigzag):
        Path(name).unlink()
    print("test_score: ok")


if __name__ == "__main__":
    demo()
