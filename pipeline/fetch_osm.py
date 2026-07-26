import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ENDPOINTS = (
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.osm.jp/api/interpreter",
)
ATTEMPTS = 3
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"

CITIES = {
    "bengaluru": {
        "bbox": (12.70, 77.30, 13.25, 77.90),
        "routes": ["subway"],
    },
    # Wide enough for the whole DMRC reach: Bahadurgarh west, Ballabhgarh south,
    # Ghaziabad and Greater Noida east. Noida's own Aqua Line falls inside it and
    # gets dropped by name, the way Navi Mumbai's does.
    "delhi": {
        "bbox": (28.25, 76.75, 28.85, 77.65),
        "routes": ["subway"],
    },
    "mumbai": {
        "bbox": (18.80, 72.70, 19.80, 73.60),
        "routes": ["subway", "train"],
        "extras": [
            'node["railway"="station"]["station"="monorail"]',
            'way["railway"="monorail"]',
        ],
    },
}


def query(city):
    s, w, n, e = CITIES[city]["bbox"]
    box = f"({s},{w},{n},{e})"
    clauses = []
    for r in CITIES[city]["routes"]:
        tag = '["colour"]' if r == "train" else ""
        clauses.append(f'  rel["type"="route"]["route"="{r}"]{tag}{box};')
    body = "\n".join(clauses)
    parts = [
        f"[out:json][timeout:300];",
        f"(\n{body}\n)->.r;",
        ".r out geom;",
        "node(r.r);",
        "out tags;",
    ]
    extras = CITIES[city].get("extras") or []
    if extras:
        extra_body = "\n".join(f"  {q}{box};" for q in extras)
        parts.append(f"(\n{extra_body}\n);")
        parts.append("out geom;")
    return "\n".join(parts) + "\n"


def fetch(city):
    if city not in CITIES:
        raise ValueError(f"unknown city {city!r}, expected one of {sorted(CITIES)}")
    ql = query(city)
    data = urllib.parse.urlencode({"data": ql}).encode()
    failures = []

    parsed = None
    for attempt in range(ATTEMPTS):
        endpoint = ENDPOINTS[attempt % len(ENDPOINTS)]
        req = urllib.request.Request(
            endpoint, data=data, headers={"User-Agent": "metro-morph-pipeline/0.1"}
        )
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                payload = resp.read()
            parsed = json.loads(payload)
            break
        except json.JSONDecodeError:
            failures.append(f"{endpoint}: non-JSON response ({payload[:120]!r})")
        except Exception as error:
            failures.append(f"{endpoint}: {error}")

    if parsed is None:
        detail = "\n  ".join(failures)
        raise RuntimeError(f"Overpass failed for {city} after {ATTEMPTS} attempts:\n  {detail}")

    out = RAW / f"{city}.json"
    out.write_text(json.dumps(parsed))
    rels = [e for e in parsed["elements"] if e["type"] == "relation"]
    print(f"{city}: {len(rels)} relations -> {out}")
    return parsed


if __name__ == "__main__":
    for name in sys.argv[1:] or ["bengaluru"]:
        fetch(name)
