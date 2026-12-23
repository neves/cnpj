"""Write only aggregate results, never keys or production records."""

import json
from pathlib import Path

from bench import records


def load(name):
    return json.loads(Path(name + ".json").read_text())


controls = [
    "census",
    "extra",
    "http",
    "slots",
    "hashed",
    "dictionary",
    "parquet-128",
    "parquet-2048",
]
out = {k: load(k) for k in controls}
out["changedLabelCompanies"] = int(Path("changed-labels.txt").read_text())
out["formats"] = {
    p.stem: load(p.stem)
    for p in sorted(Path().glob("*-*.json"))
    if p.stem not in controls
}
tally = {
    "observations": 0,
    "noCompany": 0,
    "noSimples": 0,
    "noPartners": 0,
    "partners": 0,
    "unresolved": 0,
}
for _, e, c, s, q, desc in records():
    tally["observations"] += 1
    tally["noCompany"] += not c
    tally["noSimples"] += not s
    tally["noPartners"] += not q
    tally["partners"] += len(q)
    tally["unresolved"] += any(v is None for d in desc.values() for v in d.values())
out["sample"] = tally
print(json.dumps(out, indent=2))
