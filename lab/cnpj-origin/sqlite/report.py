"""Aggregate benchmark files without keys or contents. Run inside sqlite-lab."""

import json
from pathlib import Path
from statistics import mean


def read(name):
    return [json.loads(line) for line in Path(name + ".jsonl").read_text().splitlines()]


results = {n: read(n) for n in ["build", "cold", "http", "pages", "checks"]}
measures = {}
for layout in results["build"]:
    if "bytes" in layout:
        measures[layout["name"]] = {
            "GB": round(layout["bytes"] * 74791845 / layout["rows"] / 1e9, 2)
        }
for row in results["checks"]:
    assert row["checked"] == 4160
assert len(results["checks"]) == len(measures)
assert len(results["pages"]) == len(measures)
for name in ["live", *measures]:
    for mode in ["hot", "cold", "random"]:
        rows = [
            row
            for row in results["cold"] + results["http"]
            if row["format"] == name and row["mode"] == mode
        ]
        if not rows:
            continue
        assert len(rows) == 2
        measures.setdefault(name, {})[mode] = dict(
            rps=round(mean(x["rps"] for x in rows), 1),
            peakMiB=round(max(x["peak"] for x in rows) / 2**20, 1),
            p50=[x["p50"] for x in rows],
            p95=[x["p95"] for x in rows],
            p99=[x["p99"] for x in rows],
        )
print(json.dumps(dict(summary=measures, **results), indent=2))
