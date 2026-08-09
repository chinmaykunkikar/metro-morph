import json

from repair import repair

LINE = {"id": "lTest", "label": "Test", "color": "FF0000"}


def node(nid, label, lon, lat):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": {"id": nid, "deg": "0", "deg_in": "0", "deg_out": "0",
                       "station_id": nid.replace("n", "s"), "station_label": label},
    }


def edge(eid, a, b, coords):
    return {
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": coords},
        "properties": {"id": eid, "from": a, "to": b, "lines": [dict(LINE)]},
    }


def broken_graph():
    return {
        "type": "FeatureCollection",
        "features": [
            node("n0", "Alpha", 77.00, 13.0),
            node("n1", "Bravo", 77.01, 13.0),
            node("n2", "Charlie", 77.02, 13.0),
            node("n3", "", 77.03, 13.0),
            node("n4", "Bravo", 77.0101, 13.0001),
            node("n5", "Echo", 77.05, 13.0),
            node("n6", "Foxtrot", 77.06, 13.0),
            node("n7", "Ghost", 77.90, 13.9),
            edge("e0", "n0", "n1", [[77.00, 13.0], [77.01, 13.0]]),
            edge("e1", "n1", "n2", [[77.01, 13.0], [77.02, 13.0]]),
            edge("e2", "n2", "n3", [[77.02, 13.0], [77.03, 13.0]]),
            edge("e3", "n2", "n2", [[77.02, 13.0], [77.02, 13.0]]),
            edge("e4", "n4", "n2", [[77.0101, 13.0001], [77.02, 13.0]]),
            edge("e5", "n5", "n6", [[77.05, 13.0], [77.06, 13.0]]),
        ],
    }


def demo():
    repaired, manifest = repair(broken_graph())
    rules = sorted({entry["rule"] for entry in manifest})
    assert rules == ["bridge-fragment", "drop-orphan-station", "drop-self-loop",
                     "fold-parallel-edge", "merge-duplicate-station", "synthesize-name"], rules

    points = [f for f in repaired["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in repaired["features"] if f["geometry"]["type"] == "LineString"]
    ids = {p["properties"]["id"] for p in points}
    assert ids == {"n0", "n1", "n2", "n3", "n5", "n6"}, ids
    assert len(edges) == 5, [e["properties"]["id"] for e in edges]

    labels = {p["properties"]["id"]: p["properties"]["station_label"] for p in points}
    assert labels["n3"] == "Station n3", labels["n3"]

    bridged = [e for e in edges if e["properties"]["id"].startswith("e-bridge")]
    assert len(bridged) == 1
    assert {bridged[0]["properties"]["from"], bridged[0]["properties"]["to"]} == {"n3", "n5"}

    assert all(p["properties"]["deg"] != "0" for p in points)

    again, second = repair(repaired)
    assert second == [], second
    assert json.dumps(again, sort_keys=True) == json.dumps(repaired, sort_keys=True)

    print("test_repair: ok")


if __name__ == "__main__":
    demo()
