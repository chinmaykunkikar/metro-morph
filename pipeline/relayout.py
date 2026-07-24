import json
import sys
from pathlib import Path

"""octi will not preserve Mumbai's topology: where corridors run parallel it
collapses stations from different lines onto shared grid cells and rewires the
adjacency (best measured was 93% of edges preserved, and no flag reached 100%).

So octi is used as a node placer, not a layout engine. We keep our own topology
and take only octi's positions, which makes every layout share one node and edge
set by construction."""


def positions(path):
    data = json.loads(Path(path).read_text())
    out = {}
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        sid = feature["properties"].get("station_id")
        if sid is not None:
            out[sid] = feature["geometry"]["coordinates"]
    return out


def relayout(source_path, layout_path, out_path):
    source = json.loads(Path(source_path).read_text())
    placed = positions(layout_path)

    node_sid = {}
    missing = []
    features = []
    for feature in source["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        props = feature["properties"]
        sid = props["station_id"]
        node_sid[props["id"]] = sid
        if sid not in placed:
            missing.append(props.get("station_label") or sid)
            continue
        moved = dict(feature)
        moved["geometry"] = {"type": "Point", "coordinates": placed[sid]}
        features.append(moved)

    dropped = 0
    for feature in source["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        props = feature["properties"]
        a = node_sid.get(props["from"])
        b = node_sid.get(props["to"])
        if a not in placed or b not in placed:
            dropped += 1
            continue
        redrawn = dict(feature)
        redrawn["geometry"] = {"type": "LineString", "coordinates": [placed[a], placed[b]]}
        features.append(redrawn)

    Path(out_path).write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    nodes = sum(1 for f in features if f["geometry"]["type"] == "Point")
    edges = sum(1 for f in features if f["geometry"]["type"] == "LineString")
    note = f", {len(missing)} unplaced" if missing else ""
    print(f"  relayout -> {out_path}  ({nodes} nodes, {edges} edges{note})")
    if missing:
        print(f"    unplaced: {', '.join(m[:22] for m in missing[:5])}")
    if dropped:
        print(f"    dropped {dropped} edge(s) with an unplaced endpoint")


if __name__ == "__main__":
    relayout(sys.argv[1], sys.argv[2], sys.argv[3])
