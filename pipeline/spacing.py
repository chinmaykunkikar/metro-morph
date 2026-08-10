import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

"""Caps how far apart a printed map may draw two consecutive stations, in the
station's own compass direction, before loom, so that octi lays out a topological
network rather than a geographic one.

This replaced a radial power warp that ran at k=0.35 for Mumbai on the theory
that 74% of its stations inside the inner quarter-radius would otherwise crush
the island city. The warp bent every straight line into an arc about the centre,
so the frame the morph calls geographic showed the Western Line bowing out to sea;
and because it ran before loom, octi built the schematic from that same bent
geometry, which is why Mumbai's plate was a tangle while Delhi's, at identity, was
clean.

Identity was not the answer either. octi keeps its drawing near its input, so it
preserves relative edge length rather than equalising it: Mumbai went in with a
90th-to-10th-percentile edge ratio of 5.9 and came out of the octilinear frame at
6.1, the island city as cramped as it started. Delhi only looked like proof that
octi equalises because Delhi arrives uniform (2.2 in, 1.6 out).

So ask for what the printed map has. Every edge gets a target vector: its own
original bearing, at no more than its mode's typical hop. Minimise

    E = sum over edges | (p_b - p_a) - d_ab |^2  +  ANCHOR * sum over nodes | p_a - geo_a |^2

which is a Laplacian least-squares, and whose stationary condition is one line:

    p_a = ( ANCHOR * geo_a + sum over neighbours ( p_b - d_ab ) ) / ( degree + ANCHOR )

Two things make it work, and both were arrived at by breaking them first. The
target is grouped by mode rather than shared or per-line (see pitches), and it is a
ceiling rather than a level (see solve). Nothing here is tuned per city: Mumbai's
bearings move a median 3 degrees, Delhi's 2 and Bengaluru's 1.
"""

SWEEPS = 4000
TOLERANCE_M = 0.5

# How hard each station is held to where it really is, against the pull of its own
# edges, in units of one edge. Small: spacing is a wish, position is a fact, but the
# wish usually wins. It is not zero because that leaves the objective blind to
# translation, and because 0.02 both settles in 197 sweeps rather than 1243 and puts
# CSMT 0.98 km north of Churchgate against a true 1.0.
#
# The alternative to holding position at all was to let bearings give — re-read every
# heading off the current solution and solve again, the usual local-global scheme for
# uniform edge length. It reaches perfectly even pitch and it is the wrong trade:
# bearings are what make the diagram recognisably Mumbai. Forty rounds turned Vasai
# Road to Naigaon by 77 degrees and reversed three Delhi edges outright.
#
# One value for every city, because it is a ratio of terms and not a distance. A
# network that already has even spacing sits near the minimum whatever this is, which
# is why Bengaluru's bearings move a degree and Delhi's two while Mumbai does the work.
ANCHOR = 0.02

# The shortest hop allowed, as a fraction of its mode's pitch, so that no two
# consecutive stations arrive closer together than roughly half a grid cell.
#
# The cap alone was not enough once foreshorten.py started feeding this stage too.
# Pulling the Kasara and Khopoli branches to 9% puts 25 stations 130 to 330 metres
# apart, which is well inside one cell, and a cap can only shrink so nothing brought
# them back. octi answers an unresolvable crowd of conflicts by evicting somebody:
# the hexalinear solve moved Mumbai Central 46 km up the sheet, so the Western Line
# drew as two parallel diagonals from the island city out past Kalyan, and it did
# that on all ten re-rolls because for that grid it is not a coin flip.
CROWDING = 0.5


def projector(points):
    lat0 = statistics.fmean(p[1] for p in points)
    scale = math.cos(math.radians(lat0))

    def to_xy(lon, lat):
        return (lon * 111320.0 * scale, lat * 110540.0)

    def to_lonlat(x, y):
        return (x / (111320.0 * scale), y / 110540.0)

    return to_xy, to_lonlat


def pitches(geo, edges, mode):
    """One target pitch per mode, the median hop of every line that shares it.

    Neither of the obvious groupings works. One pitch for the whole network is what
    folded Dahisar East: Mumbai's metro lines stop every kilometre and its suburban
    lines every two, so levelling everything to one 1.54 km tick stretches each
    metro branch by half and shrinks Western by a quarter, and since Line 2A and the
    Western Line run side by side up the same coast for thirty kilometres they slide
    past each other until the metro's northern terminus surfaces above the suburban
    line's.

    One pitch per line breaks the other thing. Central's own median is 2.51 km,
    which is a compromise between 1.2 km island-city hops and the 3.6 km stride out
    to Kasara; holding the island city to it stretches Central's seven hops from
    CSMT to Dadar past Western's eight from Churchgate, and CSMT prints 2.6 km south
    of Churchgate with the two lines crossing. Those two run up the island a
    kilometre apart and everybody knows it.

    Mode is the grouping the reference MMR map uses. Its metro columns are visibly
    denser than the suburban ones beside them: Line 2A carries seventeen stops down
    the same height Western spends eight on. But every suburban line shares one
    tick, so hop counts alone decide which of two parallel lines reaches a shared
    interchange first, which is what keeps Churchgate below CSMT.

    The pitch is a ceiling, not a target: see solve()."""
    lengths = defaultdict(list)
    for a, b, lines in edges:
        span = math.dist(geo[a], geo[b])
        for line in lines:
            lengths[mode.get(line, "metro")].append(span)
    return {group: statistics.median(spans) for group, spans in lengths.items()}


def solve(geo, edges, mode, straight=0.0):
    """Positions minimising E, by Gauss-Seidel. The anchor term is what makes this
    solvable as it stands: without it the objective is blind to translation and
    needs a node pinned per component.

    With straight > 0 the objective gains a term per degree-2 station: the
    squared distance between the station and the midpoint of its two
    neighbours, weighted by straight. This is the natural engine's placer
    (Wang & Chi's angle constraint in its linear form): chains relax toward
    smooth runs while the anchor holds their bearings, and the octi path
    passes 0 and is untouched.

    The pitch is a ceiling: no hop is drawn longer than its mode's typical hop, and
    nothing shorter is ever stretched up to it. Levelling in both directions broke
    the one relationship in this network nobody will forgive. Western's island-city
    path bulges 2.6 km west at Charni Road before returning east to Dadar, and
    stretching its 1.3 km hops up to the 2.08 km suburban tick stretches that bulge
    with them, which spends the extra arc length sideways instead of northward. So
    Western's eight hops from Dadar reached less far south than Central's seven, and
    Churchgate printed north of CSMT with the two lines crossing.

    Capping instead is enough anyway. The core was never cramped because the island
    city is drawn too small; it was cramped because Central strides out to Kasara
    three times as far per hop, and Vasai Road-Diva five. Shrink those and the core
    keeps its true share of a field the fitter rescales regardless."""
    pitch = pitches(geo, edges, mode)
    fallback = statistics.median(pitch.values()) if pitch else 0.0

    adjacent = defaultdict(list)
    live = []
    for a, b, lines in edges:
        if math.dist(geo[a], geo[b]) < 1e-9:
            continue
        live.append((a, b, lines))
        adjacent[a].append(b)
        adjacent[b].append(a)

    chain = {node: tuple(nbrs) for node, nbrs in adjacent.items() if len(nbrs) == 2}

    desired = {}
    for a, b, lines in live:
        dx, dy = geo[b][0] - geo[a][0], geo[b][1] - geo[a][1]
        span = math.hypot(dx, dy)
        shared = [pitch[mode.get(line, "metro")] for line in lines if mode.get(line, "metro") in pitch]
        ceiling = statistics.median(shared) if shared else fallback
        target = min(max(span, ceiling * CROWDING), ceiling)
        desired[(a, b)] = (target * dx / span, target * dy / span)

    position = dict(geo)
    for sweep in range(SWEEPS):
        shift = 0.0
        for node in sorted(adjacent):
            x = ANCHOR * geo[node][0]
            y = ANCHOR * geo[node][1]
            for neighbour in adjacent[node]:
                wanted = desired.get((node, neighbour))
                if wanted is None:
                    wanted = desired[(neighbour, node)]
                    x += position[neighbour][0] + wanted[0]
                    y += position[neighbour][1] + wanted[1]
                else:
                    x += position[neighbour][0] - wanted[0]
                    y += position[neighbour][1] - wanted[1]
            weight = len(adjacent[node]) + ANCHOR
            if straight:
                pair = chain.get(node)
                if pair:
                    u, w = pair
                    x += 2 * straight * (position[u][0] + position[w][0])
                    y += 2 * straight * (position[u][1] + position[w][1])
                    weight += 4 * straight
                for centre in adjacent[node]:
                    cpair = chain.get(centre)
                    if cpair:
                        other = cpair[1] if cpair[0] == node else cpair[0]
                        x += straight * (2 * position[centre][0] - position[other][0])
                        y += straight * (2 * position[centre][1] - position[other][1])
                        weight += straight
            moved = (x / weight, y / weight)
            shift = max(shift, math.dist(position[node], moved))
            position[node] = moved
        if shift < TOLERANCE_M:
            break

    return position, pitch, sweep + 1


def similarity(source, moved):
    """The rotate-scale-translate carrying one edge's old endpoints onto its new
    ones, so the intermediate track vertices keep their share of the bend. octi
    straightens the result, but loom orders parallel lines off this geometry and
    wants a corridor that still curves the way the corridor does."""
    (ax, ay), (bx, by) = source
    (px, py), (qx, qy) = moved
    dx, dy = bx - ax, by - ay
    span = dx * dx + dy * dy
    if span < 1e-18:
        return lambda x, y: (px, py)
    ex, ey = qx - px, qy - py
    cos = (dx * ex + dy * ey) / span
    sin = (dx * ey - dy * ex) / span

    def apply(x, y):
        ux, uy = x - ax, y - ay
        return (px + cos * ux - sin * uy, py + sin * ux + cos * uy)

    return apply


def modes(src):
    """Read the line manifest osm2graph writes beside the graph. Keyed under both
    the corridor name and the label the edges carry, because osm2graph strips
    " Line" off the latter: keying only the manifest name left every suburban line
    but Nerul-Uran falling through to the metro default, which set the suburban
    tick to 3130 m off a sample of eight edges."""
    stem = Path(src).name.replace("-graph.json", "").replace("-geo.json", "")
    manifest = Path(src).parent / f"{stem}-lines.json"
    if not manifest.exists():
        print(f"   WARN no line manifest beside {src}; every line defaults to the metro pitch")
        return {}
    out = {}
    for line, entry in json.loads(manifest.read_text()).items():
        mode = entry.get("mode", "metro")
        out[line] = mode
        out[line.replace(" Line", "")] = mode
    return out


def within(geo, edges, position):
    """The worst 90th-to-10th-percentile hop ratio inside a single line, which is
    the quantity this stage exists to flatten, before and after."""
    was = defaultdict(list)
    now = defaultdict(list)
    for a, b, lines in edges:
        for line in lines:
            was[line].append(math.dist(geo[a], geo[b]))
            now[line].append(math.dist(position[a], position[b]))
    def worst(table):
        out = ("", 0.0)
        for line, spans in table.items():
            spans.sort()
            if len(spans) < 3:
                continue
            ratio = spans[int(0.9 * (len(spans) - 1))] / max(spans[int(0.1 * (len(spans) - 1))], 1e-9)
            if ratio > out[1]:
                out = (line, ratio)
        return out
    return worst(was), worst(now)


def spread(geo, edges, position):
    lengths = sorted(math.dist(position[a], position[b]) for a, b, _ in edges)
    before = sorted(math.dist(geo[a], geo[b]) for a, b, _ in edges)
    pick = lambda xs, q: xs[int(q * (len(xs) - 1))]
    return (pick(before, 0.9) / max(pick(before, 0.1), 1e-9),
            pick(lengths, 0.9) / max(pick(lengths, 0.1), 1e-9))


def drift(geo, edges, position, label):
    """How far each edge had to turn. The number that catches a fold: a branch
    driven back through its own line shows up here as a heading past 90 degrees
    long before anyone notices Virar printed south of Dahisar."""
    turned = []
    for a, b, _ in edges:
        was = (geo[b][0] - geo[a][0], geo[b][1] - geo[a][1])
        now = (position[b][0] - position[a][0], position[b][1] - position[a][1])
        scale = math.hypot(*was) * math.hypot(*now)
        if scale < 1e-9:
            continue
        cosine = (was[0] * now[0] + was[1] * now[1]) / scale
        turned.append((math.degrees(math.acos(max(-1.0, min(1.0, cosine)))), a, b))
    turned.sort(reverse=True)
    angles = sorted(t[0] for t in turned)
    return (statistics.median(angles), angles[int(0.9 * (len(angles) - 1))],
            [(round(t[0]), label.get(t[1], t[1]), label.get(t[2], t[2])) for t in turned[:3]])


def apply(src, dest, straight=0.0):
    data = json.loads(Path(src).read_text())
    points = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    if not points:
        raise SystemExit(f"{src}: no station nodes to space")

    to_xy, to_lonlat = projector([f["geometry"]["coordinates"] for f in points])
    geo = {f["properties"]["id"]: to_xy(*f["geometry"]["coordinates"]) for f in points}

    edges = []
    for feature in data["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        props = feature["properties"]
        a, b = props["from"], props["to"]
        if a in geo and b in geo and a != b:
            carried = tuple(line["label"] for line in props.get("lines", []))
            edges.append((a, b, carried))
    if not edges:
        raise SystemExit(f"{src}: no edges to space")

    position, pitch, sweeps = solve(geo, edges, modes(src), straight)

    for feature in points:
        feature["geometry"]["coordinates"] = list(to_lonlat(*position[feature["properties"]["id"]]))
    for feature in data["features"]:
        if feature["geometry"]["type"] != "LineString":
            continue
        a, b = feature["properties"]["from"], feature["properties"]["to"]
        if a not in position or b not in position:
            continue
        move = similarity((geo[a], geo[b]), (position[a], position[b]))
        feature["geometry"]["coordinates"] = [
            list(to_lonlat(*move(*to_xy(x, y)))) for x, y in feature["geometry"]["coordinates"]
        ]

    Path(dest).write_text(json.dumps(data))
    was, now = spread(geo, edges, position)
    label = {f["properties"]["id"]: f["properties"].get("station_label", "?") for f in points}
    middle, ninth, worst = drift(geo, edges, position, label)
    (loose, before), (still, after) = within(geo, edges, position)
    ticks = ", ".join(f"{group} {value:.0f} m" for group, value in sorted(pitch.items()))
    print(f"{ticks}, {sweeps} sweeps -> {dest}")
    print(f"   worst hop ratio inside one line: {loose} {before:.1f} -> {still} {after:.1f}")
    print(f"   across the whole network: {was:.1f} -> {now:.1f}")
    print(f"   bearings turned: median {middle:.0f}deg, p90 {ninth:.0f}deg, worst "
          + ", ".join(f"{a}deg {x} to {y}" for a, x, y in worst))
    if worst and worst[0][0] >= 90:
        print(f"   WARN an edge reversed; a branch has folded back through its own line")


if __name__ == "__main__":
    apply(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.0)
