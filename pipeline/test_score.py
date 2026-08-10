import json
import tempfile
from pathlib import Path

from score import FLIPS_PER_STATION_CAP, WEIGHTS, score

LINE = {"id": "lTest", "label": "Test", "color": "FF0000"}


def rescore(vector, stations):
    return (WEIGHTS["bendiness"] * min(vector["bendiness"] / 45.0, 1.0)
            + WEIGHTS["flips"] * min(vector["flips"] / stations / FLIPS_PER_STATION_CAP, 1.0)
            + WEIGHTS["crossings"] * min(vector["crossings"] / 10.0, 1.0)
            + WEIGHTS["angular_resolution"] * (1.0 - vector["angular_resolution"])
            + WEIGHTS["pitch_ratio"] * min((vector["pitch_ratio"] - 1.0) / 5.0, 1.0)
            + WEIGHTS["displacement"] * min(vector["displacement"] / 0.5, 1.0))


def calibration():
    chosen = rescore({"bendiness": 6.63, "flips": 303, "crossings": 5, "angular_resolution": 0.571,
                      "pitch_ratio": 5.46, "displacement": 0.1132}, 184)
    rejected = rescore({"bendiness": 7.11, "flips": 366, "crossings": 4, "angular_resolution": 0.571,
                        "pitch_ratio": 4.58, "displacement": 0.115}, 184)
    assert chosen < rejected, (chosen, rejected)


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

    calibration()

    for name in (straight, zigzag):
        Path(name).unlink()
    print("test_score: ok")


if __name__ == "__main__":
    demo()
