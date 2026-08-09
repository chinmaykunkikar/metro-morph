import json
import sys
from pathlib import Path


def stamp(path):
    """topo inserts junction nodes that carry no station_id. Give them synthetic
    ones so the same node set survives octi and every layout stays comparable."""
    data = json.loads(Path(path).read_text())
    stamped = 0
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        props = feature["properties"]
        if "station_id" in props:
            continue
        lon, lat = feature["geometry"]["coordinates"]
        props["station_id"] = f"j{lon:.7f}_{lat:.7f}"
        props["station_label"] = ""
        stamped += 1

    # topo can split a station into two nodes where corridors run parallel.
    # Correspondence only needs uniqueness, so suffix the repeats rather than fail.
    seen, split = {}, []
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        props = feature["properties"]
        sid = props["station_id"]
        if sid in seen:
            seen[sid] += 1
            props["station_id"] = f"{sid}#{seen[sid]}"
            split.append(props.get("station_label") or sid)
        else:
            seen[sid] = 1

    # loom emits heap addresses as node and edge ids, fresh on every run, which
    # breaks byte-stable golden plates (ADR-005). Renumber canonically off
    # station_id, which is stable across runs.
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    edges = [f for f in data["features"] if f["geometry"]["type"] == "LineString"]
    order = sorted(points, key=lambda f: f["properties"]["station_id"])
    rename = {f["properties"]["id"]: f"n{i}" for i, f in enumerate(order)}
    for feature in points:
        feature["properties"]["id"] = rename[feature["properties"]["id"]]
    for feature in edges:
        props = feature["properties"]
        props["from"] = rename.get(props["from"], props["from"])
        props["to"] = rename.get(props["to"], props["to"])
    for i, feature in enumerate(sorted(edges, key=lambda f: (f["properties"]["from"], f["properties"]["to"]))):
        feature["properties"]["id"] = f"e{i}"

    Path(path).write_text(json.dumps(data))
    print(f"stamped {stamped} junction node(s); {len(seen) + len(split)} unique ids")
    if split:
        print(f"topo split {len(split)} station(s): {', '.join(s[:24] for s in split[:4])}")


if __name__ == "__main__":
    stamp(sys.argv[1])
