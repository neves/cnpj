"""Tail cases, cold SQLite read shape, code lists, branch load across the entire month."""

import collections
import gzip
import hashlib
import itertools
import signal
import struct
import sys
from pathlib import Path

import apsw
import orjson as js

from bench import expand, records, stats
from prepare import DOMAINS, connect


def cold():
    # Record actual ranges requested from a cold, immutable SQLite VFS.
    spans = []

    class Spy(apsw.VFSFile):
        def xRead(self, n, offset):
            spans.append((offset, n))
            return super().xRead(n, offset)

    class Trace(apsw.VFS):
        def xOpen(self, name, flags):
            return Spy("", name, flags)

    _vfs = Trace("trace", "")
    ns = []
    bs = []
    keys = js.loads(Path("queries.json").read_bytes())
    for key in keys[32:]:
        spans.clear()
        path = Path("sqlite-tuple-gz-1", str(int(key[:8]) // 2048)).absolute()
        db = apsw.Connection(
            path.as_uri() + "?immutable=1",
            flags=apsw.SQLITE_OPEN_READONLY | apsw.SQLITE_OPEN_URI,
            vfs="trace",
        )
        r = db.execute("select v from r where k=?", (key,)).fetchone()
        db.close()
        assert js.loads(gzip.decompress(r[0]))[0] == key
        ns.append(len(spans))
        bs.append(sum(n for _, n in spans))
    return {"reads": stats(ns), "bytes": stats(bs)}


def load_factors():
    index = Path(sys.argv[1]).read_bytes()
    offsets = struct.unpack_from("<100001I", index)
    bins = [0] * 262144
    byroot = collections.Counter()
    for j in range(100000):
        for pos in range(offsets[j], offsets[j + 1], 3):
            suffix = int.from_bytes(index[pos : pos + 3], "little")
            key = f"{j:05}{suffix:07}"
            byroot[key[:8]] += 1
            bins[
                int.from_bytes(hashlib.sha256(key.encode()).digest()[:4], "big")
                % len(bins)
            ] += 1
    bins[
        int.from_bytes(hashlib.sha256(b"00000000E08G").digest()[:4], "big") % len(bins)
    ] += 1
    return {
        "total": sum(bins),
        "empty": bins.count(0),
        "counts": stats(bins),
        "large": sum(n + 1 for n in byroot.values() if n >= 100),
    }


def stress():
    out = []
    for _, rows in itertools.groupby(records("stress.ndjson"), lambda r: r[0][:8]):
        rows = list(rows)
        info = {"n": len(rows), "partners": len(rows[0][4])}
        for label, data in [
            ("one", js.dumps(expand(rows[0]))),
            ("primary", js.dumps(rows[0])),
            ("all", js.dumps(rows)),
            ("shared", js.dumps([rows[0][2:5], [[r[0], r[1], r[5]] for r in rows]])),
        ]:
            info[label] = [
                len(data),
                len(gzip.compress(data, compresslevel=6, mtime=0)),
            ]
        out.append(info)
    return out


def catalogs():
    out = {}
    for ts in [DOMAINS, ["naturezas"]]:
        buf = js.dumps(
            {
                t: {
                    str(k): v
                    for k, v in connect(t).execute("SELECT codigo,descricao FROM " + t)
                }
                for t in ts
            }
        )
        out["+".join(ts)] = [
            len(buf),
            len(gzip.compress(buf, compresslevel=6, mtime=0)),
        ]
    return out


def run(proc):
    def stop(*_):
        print("cutoff:", proc.__name__, "completed:", list(out), flush=True)
        raise SystemExit(124)

    signal.signal(signal.SIGALRM, stop)
    signal.alarm(0)
    signal.setitimer(
        signal.ITIMER_REAL,
        js.loads(Path("reference-named-gz-1.json").read_bytes())["seconds"],
    )
    result = proc()
    signal.alarm(0)
    print(proc.__name__, result, flush=True)
    return result


out = {}
for proc in (cold, stress, catalogs, load_factors):
    out[proc.__name__] = run(proc)
Path("extra.json").write_bytes(js.dumps(out))
