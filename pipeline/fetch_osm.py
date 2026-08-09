import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import cityconfig

ENDPOINTS = (
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.osm.jp/api/interpreter",
)
ATTEMPTS = 3
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"


def query(cfg):
    s, w, n, e = cfg["bbox"]
    box = f"({s},{w},{n},{e})"
    clauses = []
    for r in cfg["routes"]:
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
    extras = cfg["extras"]
    if extras:
        extra_body = "\n".join(f"  {q}{box};" for q in extras)
        parts.append(f"(\n{extra_body}\n);")
        parts.append("out geom;")
    return "\n".join(parts) + "\n"


def fetch(city):
    ql = query(cityconfig.load(city))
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
