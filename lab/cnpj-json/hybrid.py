"""Fixed per-primary ranges and hashed branch objects. Test full routing on a sample."""

import gzip
import hashlib
import signal
import struct
import sys
import time
from collections import defaultdict
from itertools import groupby
from pathlib import Path

import orjson as js

from bench import records, stats


def branch(key, n):
    return int.from_bytes(hashlib.sha256(key[:12].encode()).digest()[:4], "big") % n


stride = int(sys.argv[1])

target = Path(f"hybrid-{stride}")
target.mkdir()
groups = defaultdict(list)
sizes = []
others = []
rowcount = 0
spill = 0
stored = 0
started = time.monotonic()


def stop(*args):
    print("cutoff", rowcount, flush=True)
    raise SystemExit(124)


signal.signal(signal.SIGALRM, stop)
signal.setitimer(
    signal.ITIMER_REAL,
    js.loads(Path("reference-named-gz-1.json").read_bytes())["seconds"],
)
for shard, rows in groupby(records(), lambda x: int(x[0][:8]) // 256):
    buf = bytearray(256 * stride)
    for r in rows:
        rowcount += 1
        if r[0][8:12] != "0001":
            others.append(r)
            continue
        raw = js.dumps(r)
        body = gzip.compress(raw, compresslevel=6, mtime=0)
        assert gzip.decompress(body) == raw
        n = len(body)
        off = (int(r[0][:8]) % 256) * stride
        if n + 4 > stride:
            # A big record has an offset and size instead of in-slot data.
            struct.pack_into("<II", buf, off, 2**31 + len(buf), n)
            buf.extend(body)
            spill += 1
            sizes.append(stride + n)
        else:
            struct.pack_into("<I", buf, off, n)
            buf[off + 4 : off + 4 + n] = body
            sizes.append(stride)
    (target / f"p{shard}").write_bytes(buf)
    stored += len(buf)
# Match the national load factor. Only this modulo changes outside the sample.
mod = round(len(others) * 262144 / 3315373)
for r in others:
    groups[branch(r[0], mod)].append(r)
bsize = []
bs = 0
for k, group in groups.items():
    raw = js.dumps(group)
    body = gzip.compress(raw, compresslevel=6, mtime=0)
    assert gzip.decompress(body) == raw
    (target / f"b{k}").write_bytes(body)
    bs += len(body)
    bsize.extend([len(body)] * len(group))
out = {
    "rows": rowcount,
    "stride": stride,
    "seconds": round(time.monotonic() - started, 4),
    "primaryBytes": stored,
    "branchBytes": bs,
    "primary": len(sizes),
    "other": len(others),
    "overflow": spill,
    "mod": mod,
    "branchResponse": stats(bsize),
    "response": stats(sizes + bsize),
}
Path(str(target) + ".json").write_bytes(js.dumps(out))
print(out, flush=True)
