import json
import math
import sys
from pathlib import Path

SIZE = 1100
PAD = 48


def load(path):
    data = json.loads(Path(path).read_text())
    nodes, edges = [], []
    for feature in data["features"]:
        if feature["geometry"]["type"] == "Point":
            nodes.append(feature)
        elif feature["geometry"]["type"] == "LineString":
            edges.append(feature)
    if not nodes or not edges:
        raise SystemExit(f"{path}: expected a line graph, got {len(nodes)} nodes / {len(edges)} edges")
    return nodes, edges


def bounds(nodes, edges):
    xs, ys = [], []
    for feature in nodes:
        x, y = feature["geometry"]["coordinates"]
        xs.append(x)
        ys.append(y)
    for feature in edges:
        for x, y in feature["geometry"]["coordinates"]:
            xs.append(x)
            ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)


def render(path, out_path, title):
    nodes, edges = load(path)
    x0, y0, x1, y1 = bounds(nodes, edges)
    span_x, span_y = max(x1 - x0, 1e-9), max(y1 - y0, 1e-9)
    scale = (SIZE - 2 * PAD) / max(span_x, span_y)
    off_x = (SIZE - span_x * scale) / 2
    off_y = (SIZE - span_y * scale) / 2

    def to_px(x, y):
        return (off_x + (x - x0) * scale, SIZE - (off_y + (y - y0) * scale))

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 {SIZE} {SIZE}">',
        f'<rect width="{SIZE}" height="{SIZE}" fill="#0b0d10"/>',
    ]

    for feature in edges:
        lines = feature["properties"].get("lines") or [{"color": "888888"}]
        pts = [to_px(x, y) for x, y in feature["geometry"]["coordinates"]]
        d = "M " + " L ".join(f"{px:.2f} {py:.2f}" for px, py in pts)
        width = 7.0
        for i, line in enumerate(lines):
            color = line.get("color", "888888")
            color = color if color.startswith("#") else f"#{color}"
            offset = (i - (len(lines) - 1) / 2) * width
            parts.append(
                f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width - 1.2:.1f}" '
                f'stroke-linecap="round" stroke-linejoin="round" '
                f'transform="translate(0 {offset:.1f})"/>'
            )

    for feature in nodes:
        x, y = to_px(*feature["geometry"]["coordinates"])
        deg = int(feature["properties"].get("deg", "2"))
        r = 5.5 if deg > 2 else 3.4
        parts.append(
            f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r}" fill="#0b0d10" stroke="#ffffff" stroke-width="2"/>'
        )

    parts.append(
        f'<text x="{PAD}" y="{PAD}" fill="#ffffff" font-family="Helvetica,Arial" '
        f'font-size="26" font-weight="600">{title}</text>'
    )
    parts.append(
        f'<text x="{PAD}" y="{PAD + 26}" fill="#8a929c" font-family="Helvetica,Arial" '
        f'font-size="15">{len(nodes)} stations &#183; {len(edges)} edges</text>'
    )
    parts.append("</svg>")
    Path(out_path).write_text("\n".join(parts))
    print(f"{out_path}  ({len(nodes)} nodes, {len(edges)} edges)")


if __name__ == "__main__":
    src = sys.argv[1]
    dest = sys.argv[2]
    label = sys.argv[3] if len(sys.argv) > 3 else Path(src).stem
    render(src, dest, label)
