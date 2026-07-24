import json
import math
import sys
from pathlib import Path

SAMPLES = 24


def index(path):
    data = json.loads(Path(path).read_text())
    nodes, id_to_sid = {}, {}
    for feature in data["features"]:
        if feature["geometry"]["type"] != "Point":
            continue
        props = feature["properties"]
        sid = props.get("station_id")
        if sid is None:
            continue
        nodes[sid] = tuple(feature["geometry"]["coordinates"])
        id_to_sid[props["id"]] = sid

    edges = {}
    for feature in data["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        props = feature["properties"]
        a = id_to_sid.get(props.get("from"))
        b = id_to_sid.get(props.get("to"))
        if a is None or b is None:
            continue
        coords = [tuple(c) for c in feature["geometry"]["coordinates"]]
        if a > b:
            a, b = b, a
            coords = coords[::-1]
        edges[(a, b)] = {"coords": coords, "lines": props.get("lines", [])}
    return nodes, edges


def resample(coords, count):
    if len(coords) < 2:
        return [coords[0]] * count if coords else []
    cum = [0.0]
    for p, q in zip(coords, coords[1:]):
        cum.append(cum[-1] + math.dist(p, q))
    total = cum[-1]
    if total == 0:
        return [coords[0]] * count
    out, j = [], 0
    for i in range(count):
        target = total * i / (count - 1)
        while j < len(cum) - 2 and cum[j + 1] < target:
            j += 1
        span = cum[j + 1] - cum[j]
        t = 0.0 if span == 0 else (target - cum[j]) / span
        out.append((
            coords[j][0] + t * (coords[j + 1][0] - coords[j][0]),
            coords[j][1] + t * (coords[j + 1][1] - coords[j][1]),
        ))
    return out


def normalize(nodes, edges):
    xs = [p[0] for p in nodes.values()]
    ys = [p[1] for p in nodes.values()]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    span = max(x1 - x0, y1 - y0) or 1.0
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2

    def fit(p):
        return ((p[0] - cx) / span, (p[1] - cy) / span)

    return (
        {k: fit(v) for k, v in nodes.items()},
        {k: {"coords": [fit(c) for c in v["coords"]], "lines": v["lines"]} for k, v in edges.items()},
    )


def morph(src_path, dst_path, t, out_path):
    a_nodes, a_edges = normalize(*index(src_path))
    b_nodes, b_edges = normalize(*index(dst_path))

    shared_nodes = a_nodes.keys() & b_nodes.keys()
    shared_edges = a_edges.keys() & b_edges.keys()
    dropped_n = (a_nodes.keys() | b_nodes.keys()) - shared_nodes
    dropped_e = (a_edges.keys() | b_edges.keys()) - shared_edges
    if dropped_n or dropped_e:
        print(f"  WARN unmatched: {len(dropped_n)} nodes, {len(dropped_e)} edges")

    features = []
    for key in sorted(shared_edges):
        pa = resample(a_edges[key]["coords"], SAMPLES)
        pb = resample(b_edges[key]["coords"], SAMPLES)
        blended = [
            [pa[i][0] + t * (pb[i][0] - pa[i][0]), pa[i][1] + t * (pb[i][1] - pa[i][1])]
            for i in range(SAMPLES)
        ]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": blended},
            "properties": {
                "id": f"e{key[0]}_{key[1]}",
                "from": key[0],
                "to": key[1],
                "lines": a_edges[key]["lines"],
            },
        })

    degree = {}
    for a, b in shared_edges:
        degree[a] = degree.get(a, 0) + 1
        degree[b] = degree.get(b, 0) + 1

    for sid in sorted(shared_nodes):
        pa, pb = a_nodes[sid], b_nodes[sid]
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1])],
            },
            "properties": {"id": sid, "station_id": sid, "deg": str(degree.get(sid, 0))},
        })

    Path(out_path).write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    print(f"  t={t:<5} {len(shared_nodes)} nodes, {len(shared_edges)} edges -> {out_path}")


if __name__ == "__main__":
    src, dst, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    for step in (float(x) for x in (sys.argv[4:] or ["0.5"])):
        morph(src, dst, step, f"{out_dir}/morph-{step:.2f}.json")
