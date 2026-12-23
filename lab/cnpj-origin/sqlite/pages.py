"""Compare page reads on the same key sequence with a bounded SQLite page cache.
These are SQLite misses, not physical disk operations."""

import json
import signal
import sys
from pathlib import Path
from statistics import mean

import apsw

name = sys.argv[1]
codec, page, digits, kind = name.split("-")
digits = int(digits)
keys = json.loads(Path("../queries.json").read_text())
paths = sorted(Path(name).glob("*data.sqlite"))
connections = {}
progress = 0


def stop(*_):
    print(json.dumps(dict(format=name, cutoff=progress)), flush=True)
    raise SystemExit(124)


signal.signal(signal.SIGALRM, stop)
signal.setitimer(signal.ITIMER_REAL, 6)
for path in paths:
    db = apsw.Connection(
        path.resolve().as_uri() + "?immutable=1",
        flags=apsw.SQLITE_OPEN_READONLY | apsw.SQLITE_OPEN_URI,
    )
    # Hold total cache at about 4 MiB across layouts.
    db.execute(f"pragma cache_size=-{max(16, 4096 // len(paths))}")
    db.execute("pragma mmap_size=0")
    connections[path.name[:digits]] = db
reads = []
for key in keys:
    db = connections[key[:digits]]
    db.status(apsw.SQLITE_DBSTATUS_CACHE_MISS, True)
    row = db.execute(
        "select body from answers where id=?", (int(key) if kind == "int" else key,)
    ).fetchone()
    assert row
    reads.append(db.status(apsw.SQLITE_DBSTATUS_CACHE_MISS, True)[0])
    progress += 1
for db in connections.values():
    db.close()
print(
    json.dumps(
        dict(
            format=name,
            count=len(keys),
            misses=round(mean(reads), 3),
            bytes=round(mean(reads) * int(page)),
            cacheKiB=max(16, 4096 // len(paths)) * len(paths),
        )
    )
)
