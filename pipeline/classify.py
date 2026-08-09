import sys

"""ADR-004: every network starts in the default class, whose style is
octilinear-beck (ADR-011). A new class needs a founding city whose plate
argues for it, plus its own ADR with the rule; until one exists this returns
the default, and the reason travels with the plate so the review queue can
show it."""


def classify(graph_path):
    return {"class": "default", "style": "octilinear-beck", "reason": "default class; no split rules exist yet"}


if __name__ == "__main__":
    verdict = classify(sys.argv[1] if len(sys.argv) > 1 else None)
    print(f"{verdict['class']} -> {verdict['style']} ({verdict['reason']})")
