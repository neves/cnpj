"""Measure direct slots without network compression and with name dictionaries."""

import gzip
import signal
from collections import defaultdict
from pathlib import Path

import orjson as js

from bench import expand, records, stats

signal.setitimer(
    signal.ITIMER_REAL,
    js.loads(Path("reference-named-gz-1.json").read_bytes())["seconds"],
)


def stop(*_):
    print("cutoff: primary records processed", len(sizes["named"]), flush=True)
    raise SystemExit(124)


sizes = defaultdict(list)
signal.signal(signal.SIGALRM, stop)
for r in records():
    if r[0][8:12] != "0001":
        continue
    raw = js.dumps(expand(r))
    sizes["named"].append(len(raw))
    sizes["named_gzip"].append(len(gzip.compress(raw, compresslevel=6, mtime=0)))
    sizes["tuple"].append(len(js.dumps(r)))
    sizes["codes_gzip"].append(
        len(gzip.compress(js.dumps(r[:5]), compresslevel=6, mtime=0))
    )
result = {}
for k, ns in sizes.items():
    result[k] = {
        "response": stats(ns),
        "overflow": {
            str(s): sum(n > s - 4 for n in ns)
            for s in [512, 768, 1024, 1536, 2048, 4096]
        },
    }
print(result)
Path("slots.json").write_bytes(js.dumps(result))
