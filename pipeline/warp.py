import json
import math
import statistics
import sys
from pathlib import Path

"""Mumbai spans 103 km but 42% of its stations sit inside the first 20 km, so a
uniform layout crushes the island city into a corner. Beck's own map solves this
by magnifying the centre and compressing the suburbs.

This applies a radial power warp around the network's density centre:

    r' = R * (r / R) ** k        with 0 < k < 1

k=1 is the identity. Lower k pushes more of the available radius to the inner
stations. Both the node positions and every edge vertex move through the same
transform, so anything else drawn in this space (coastline, water) must be warped
with the same k to stay registered.
"""

# Bengaluru spans 40 km with even spacing and needs no warp; k=1 is the identity.
# Delhi is 48 x 45 km and reads as evenly spread by the only measure that matters
# here: 28% of its stations sit inside the inner quarter-radius, against Bengaluru's
# 29% and Mumbai's 74%. A city being large is not what asks for the warp; a city
# being lopsided is.
CITY_K = {
    "bengaluru": 1.0,
    "delhi": 1.0,
    "mumbai": 0.35,
}
DEFAULT_K = 1.0


def resolve_k(arg):
    if arg is None:
        return DEFAULT_K
    try:
        return float(arg)
    except ValueError:
        return CITY_K.get(arg, DEFAULT_K)


def radial_fractions(points):
    lat0 = statistics.fmean(p[1] for p in points)
    scale = math.cos(math.radians(lat0))
    xs = [p[0] * 111320.0 * scale for p in points]
    ys = [p[1] * 110540.0 for p in points]
    cx, cy = statistics.median(xs), statistics.median(ys)
    dists = [math.hypot(x - cx, y - cy) for x, y in zip(xs, ys)]
    radius = max(dists) or 1.0
    return [d / radius for d in dists]


def make_warp(points, k):
    lat0 = statistics.fmean(p[1] for p in points)
    scale = math.cos(math.radians(lat0))

    def to_xy(lon, lat):
        return (lon * 111320.0 * scale, lat * 110540.0)

    def to_lonlat(x, y):
        return (x / (111320.0 * scale), y / 110540.0)

    xs = [to_xy(*p)[0] for p in points]
    ys = [to_xy(*p)[1] for p in points]
    cx, cy = statistics.median(xs), statistics.median(ys)
    radius = max(math.hypot(x - cx, y - cy) for x, y in zip(xs, ys)) or 1.0

    def warp(lon, lat):
        x, y = to_xy(lon, lat)
        dx, dy = x - cx, y - cy
        r = math.hypot(dx, dy)
        if r == 0:
            return (lon, lat)
        factor = radius * (r / radius) ** k / r
        return to_lonlat(cx + dx * factor, cy + dy * factor)

    return warp, radius


def apply(src, dest, k):
    data = json.loads(Path(src).read_text())
    stations = [f["geometry"]["coordinates"] for f in data["features"] if f["geometry"]["type"] == "Point"]
    if not stations:
        raise SystemExit(f"{src}: no station nodes to warp")

    if k == 1.0:
        Path(dest).write_text(json.dumps(data))
        print(f"warp k=1.0 (identity) -> {dest}")
        return

    warp, radius = make_warp(stations, k)

    for feature in data["features"]:
        geom = feature["geometry"]
        if geom["type"] == "Point":
            geom["coordinates"] = list(warp(*geom["coordinates"]))
        elif geom["type"] == "LineString":
            geom["coordinates"] = [list(warp(x, y)) for x, y in geom["coordinates"]]

    Path(dest).write_text(json.dumps(data))
    fracs = radial_fractions(stations)
    before = sum(1 for f in fracs if f <= 0.25)
    after = sum(1 for f in fracs if f ** k <= 0.25)
    total = len(fracs)
    print(f"warped k={k} (extent {radius / 1000:.0f} km) -> {dest}")
    print(f"   stations inside the inner quarter-radius: "
          f"{before} ({100 * before / total:.0f}%) -> {after} ({100 * after / total:.0f}%)")


if __name__ == "__main__":
    src, dest = sys.argv[1], sys.argv[2]
    apply(src, dest, resolve_k(sys.argv[3] if len(sys.argv) > 3 else None))
