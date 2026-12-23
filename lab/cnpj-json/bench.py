"""Run from the private working directory. One run per format on identical rows."""

import gzip
import itertools
import math
import signal
import sqlite3
import struct
import sys
import time
from pathlib import Path

import brotli
import msgpack
import orjson as js
import zstandard as zstd

schema = js.loads(Path("schema.json").read_bytes())
population = 74_791_846


def fields(table, row):
    return dict(zip(schema[table], row, strict=True)) if row is not None else None


def expand(r):
    key, e, c, s, q, d = r
    return {
        "cnpj": key,
        "estabelecimento": fields("estabelecimentos", e),
        "empresa": fields("empresas", c),
        "simples": fields("simples", s),
        "socios": [fields("socios", x) for x in q],
        "descricoes": d,
    }


def stats(xs):
    if not xs:
        return {}
    xs.sort()
    return dict(
        avg=round(sum(xs) / len(xs), 2),
        **{"p" + str(p): xs[math.ceil(p * len(xs) / 100) - 1] for p in (50, 95, 99)},
        max=xs[-1],
    )


def records(file="records.ndjson"):
    with open(file, "rb") as f:
        for line in f:
            yield js.loads(line)


def baseline():
    # One file per CNPJ. Compression, writing and byte-for-byte decompression checks.
    prev = None
    for r in records():
        raw = js.dumps(expand(r))
        body = gzip.compress(raw, compresslevel=6, mtime=0)
        path = target / r[0][:3] / r[0]
        if path.parent != prev:
            path.parent.mkdir(exist_ok=True)
            prev = path.parent
        path.write_bytes(body)
        assert gzip.decompress(body) == raw
        info["raw"] += len(raw)
        add(len(body), 1)
        counts.append(len(raw))
    info["plain"] = stats(counts)


def add(n, count):
    info["rows"] += count
    info["bytes"] += n
    info["objects"] += 1
    sizes.extend([n] * count)
    objs.append(n)


def encode(rows):
    if mode == "named":
        return js.dumps([expand(r) for r in rows])
    if mode == "msgpack":
        return msgpack.packb(rows)
    if mode == "codes":
        return js.dumps([r[:5] for r in rows])
    if mode == "shared":
        shared = {}
        for key, e, c, s, q, d in rows:
            shared.setdefault(key[:8], [c, s, q, []])[3].append([key[8:], e, d])
        return js.dumps(shared)
    return js.dumps(rows)


def compress(raw):
    if codec == "br":
        return brotli.compress(raw, quality=4)
    if codec == "zstd":
        return zc.compress(raw)
    if codec == "raw":
        return raw
    return gzip.compress(raw, compresslevel=6, mtime=0)


def check(body, raw):
    if codec == "br":
        assert brotli.decompress(body) == raw
    elif codec == "zstd":
        assert zd.decompress(body) == raw
    elif codec != "raw":
        assert gzip.decompress(body) == raw


def grouped():
    # Every sampled window is complete and aligned to all tested sizes.
    for base, chunk in itertools.groupby(
        records(), lambda r: int(r[0][:8]) // 2048 * 2048
    ):
        groups = itertools.groupby(
            chunk, lambda r, base=base: (int(r[0][:8]) - base) // width
        )
        pack = bytearray()
        offsets = []
        for slot, items in groups:
            rows = list(items)
            raw = encode(rows)
            body = compress(raw)
            check(body, raw)
            if layout == "pack":
                while len(offsets) <= slot:
                    offsets.append(len(pack))
                pack.extend(body)
            else:
                (target / str(base // width + slot)).write_bytes(body)
            info["raw"] += len(raw)
            add(len(body), len(rows))
        if layout == "pack":
            entries = 2048 // width + 1
            offsets.extend([len(pack)] * (entries - len(offsets)))
            header = struct.pack(f"<{entries}I", *(v + entries * 4 for v in offsets))
            (target / str(base // 2048)).write_bytes(header + pack)
            info["bytes"] += len(header)
            info["packs"] += 1


def keyed():
    # Isolate one full establishment per compressed member, no sibling branches.
    for base, chunk in itertools.groupby(records(), lambda r: int(r[0][:8]) // 2048):
        db = None
        if layout == "sqlite":
            db = sqlite3.connect(target / str(base))
            db.executescript(
                "PRAGMA page_size=4096;CREATE TABLE r(k TEXT PRIMARY KEY,v BLOB) WITHOUT ROWID;"
            )
        buf = bytearray()
        for r in chunk:
            raw = js.dumps(r)
            body = compress(raw)
            check(body, raw)
            info["raw"] += len(raw)
            add(len(body), 1)
            if db:
                db.execute("INSERT INTO r VALUES (?,?)", (r[0], body))
            else:
                buf.extend(body)
        if db:
            db.commit()
            db.close()
            info["dbBytes"] += (target / str(base)).stat().st_size
        else:
            (target / str(base)).write_bytes(buf)


def fixed():
    # One deterministic byte range with a per-slot companion for overflows.
    # First 4 bytes: 0 empty, n gzip length, 0xffffffff external object.
    for base, chunk in itertools.groupby(records(), lambda r: int(r[0][:8]) // 2048):
        buf = bytearray(2048 // width * stride)
        info["bytes"] += len(buf)
        info["packs"] += 1
        for slot, items in itertools.groupby(
            chunk, lambda r: int(r[0][:8]) % 2048 // width
        ):
            rows = list(items)
            raw = encode(rows)
            body = compress(raw)
            check(body, raw)
            pos = slot * stride
            n = len(body)
            if n + 4 > stride:
                struct.pack_into("<I", buf, pos, 0xFFFFFFFF)
                (target / ("x" + str(base * (2048 // width) + slot))).write_bytes(body)
                info["bytes"] += n
                info["overflowRows"] += len(rows)
                info["objects"] += 1
                sizes.extend([stride + n] * len(rows))
            else:
                struct.pack_into("<I", buf, pos, n)
                buf[pos + 4 : pos + 4 + n] = body
                sizes.extend([stride] * len(rows))
            objs.append(n)
            info["rows"] += len(rows)
        (target / str(base)).write_bytes(buf)


def save(status):
    info.update(status=status, seconds=round(time.monotonic() - start, 4))
    if status == "ok":
        info.update(response=stats(sizes), objectSize=stats(objs))
    Path(label + ".json").write_bytes(js.dumps(info))
    print(label, info, flush=True)


if __name__ == "__main__":
    layout, mode, codec, number = sys.argv[1:5]
    width = int(number)
    stride = int(sys.argv[5]) if len(sys.argv) > 5 else 0
    label = "-".join(sys.argv[1:])
    target = Path(label)
    target.mkdir()
    zc = zstd.ZstdCompressor(level=3)
    zd = zstd.ZstdDecompressor()
    sizes, objs, counts = [], [], []
    info = {
        "rows": 0,
        "bytes": 0,
        "raw": 0,
        "objects": 0,
        "packs": 0,
        "overflowRows": 0,
        "dbBytes": 0,
    }
    start = time.monotonic()
    if layout != "reference":
        ref = js.loads(Path("reference-named-gz-1.json").read_bytes())

        def stop(*_):
            save("cutoff")
            sys.exit(124)

        signal.signal(signal.SIGALRM, stop)
        signal.setitimer(signal.ITIMER_REAL, ref["seconds"])
    if layout == "reference":
        baseline()
    elif layout == "fixed":
        fixed()
    elif layout in ("sqlite", "keyed"):
        keyed()
    else:
        grouped()
    save("ok")
