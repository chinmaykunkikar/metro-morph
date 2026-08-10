import json
import sys
from pathlib import Path

"""The only hand-written input the factory accepts: one file per city under
config/cities/ (ADR-006). Everything else is derived or repaired."""

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "cities"

DEFAULTS = {
    "notes": "",
    "routes": ["subway"],
    "extras": [],
    "corridor_overrides": [],
    "aliases": {},
    "monorail": None,
    "foreshorten": {},
    "drop_stations": [],
    "grid_size": "100%",
    "diag_pen": 0.5,
    "mip_diag_pen": 0.0,
    "mip_vertical": [],
    "mip_west_of": [],
    "mip_split": [],
    "verify": {"parallel": [], "north_of": []},
}


def cities():
    return sorted(p.stem for p in CONFIG.glob("*.json"))


def load(city):
    path = CONFIG / f"{city}.json"
    if not path.exists():
        raise SystemExit(f"no config for {city!r}; expected {path} (known: {', '.join(cities())})")
    cfg = json.loads(path.read_text())
    for key in ("bbox", "lines"):
        if key not in cfg:
            raise SystemExit(f"{path} is missing required key {key!r}")
    return {**DEFAULTS, **cfg, "verify": {**DEFAULTS["verify"], **cfg.get("verify", {})}}


if __name__ == "__main__":
    value = load(sys.argv[1])[sys.argv[2]]
    if isinstance(value, list):
        print(",".join(str(v) for v in value))
    elif isinstance(value, dict):
        print(json.dumps(value))
    else:
        print(value)
