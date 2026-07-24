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
    "mumbai": {
        "bbox": (18.80, 72.70, 19.80, 73.60),
        "routes": ["subway", "train"],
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
    return (
        f"[out:json][timeout:300];\n(\n{body}\n)->.r;\n"
        ".r out geom;\n"
        "node(r.r);\n"
        "out tags;\n"
    )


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
