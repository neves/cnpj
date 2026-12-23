"""Run in a new subdirectory of the private lab/cnpj-json workspace."""

import gzip
import json
import signal
import sqlite3
import struct
import sys
import time
import zlib
from pathlib import Path

import orjson as js
import zstandard as zstd

root = Path("..")
columns = js.loads((root / "schema.json").read_bytes())
limit = js.loads((root / "reference-named-gz-1.json").read_bytes())["seconds"]
name = sys.argv[1]
started = time.monotonic()
processed = 0


def stop(*_):
    print(
        json.dumps({"cutoff": name, "processed": processed, "limit": limit}), flush=True
    )
    sys.exit(124)


signal.signal(signal.SIGALRM, stop)
signal.setitimer(signal.ITIMER_REAL, limit)


def expand(r):
    def fields(t, row):
        return dict(zip(columns[t], row, strict=True)) if row else None

    key, e, c, s, q, desc = r
    return js.dumps(
        dict(
            cnpj=key,
            estabelecimento=fields("estabelecimentos", e),
            empresa=fields("empresas", c),
            simples=fields("simples", s),
            socios=[fields("socios", p) for p in q],
            descricoes=desc,
        )
    )


def spool():
    with open(root / "records.ndjson", "rb") as f:
        for line in f:
            r = js.loads(line)
            yield r[0], expand(r)


def data(codec):
    with open(codec + ".dat", "rb") as f:
        while header := f.read(18):
            key, n = struct.unpack("<14sI", header)
            body = f.read(n)
            assert len(body) == n
            yield key.decode(), body


def prepare(codec):
    global processed
    if codec == "dict":
        # Train on the first 10,000 records. Report held-out sizes separately.
        import itertools

        dictionary = zstd.train_dictionary(
            32768, [b for _, b in itertools.islice(data("raw"), 10000)]
        ).as_bytes()
        Path("dict.bin").write_bytes(dictionary)
    keys = []
    size = held = 0
    with open(codec + ".dat", "xb") as out:
        for key, body in spool() if codec == "raw" else data("raw"):
            if codec == "gz":
                body = gzip.compress(body, compresslevel=6, mtime=0)
            if codec == "dict":
                enc = zlib.compressobj(level=4, wbits=-15, zdict=dictionary)
                body = enc.compress(body) + enc.flush()
            out.write(struct.pack("<14sI", key.encode(), len(body)))
            out.write(body)
            if processed >= 10000:
                held += len(body)
            size += len(body)
            if codec == "raw":
                keys.append(key)
            processed += 1
    if keys:
        assert sorted(keys) == keys
        Path("keys.json").write_bytes(js.dumps(keys))
    return {"body": size, "held": held}


def build():
    global processed
    codec, page, digits, kind = name.split("-")
    digits = int(digits)
    folder = Path(name)
    folder.mkdir()
    db = None
    prefix = None
    for key, body in data(codec):
        if prefix != key[:digits]:
            if db:
                db.commit()
                db.close()
            prefix = key[:digits]
            db = sqlite3.connect(folder / (prefix + "data.sqlite"))
            db.executescript(
                f"PRAGMA page_size={int(page)}; PRAGMA synchronous=OFF; PRAGMA journal_mode=OFF;"
            )
            if kind == "int":
                db.execute(
                    "CREATE TABLE answers(id INTEGER PRIMARY KEY,body BLOB NOT NULL)"
                )
            else:
                db.execute(
                    "CREATE TABLE answers(id TEXT PRIMARY KEY,body BLOB NOT NULL) WITHOUT ROWID"
                )
            db.execute("BEGIN")
        db.execute(
            "INSERT INTO answers VALUES(?,?)",
            (int(key) if kind == "int" else key, body),
        )
        processed += 1
    db.commit()
    db.close()
    files = list(folder.glob("*.sqlite"))
    return {"bytes": sum(p.stat().st_size for p in files), "files": len(files)}


out = build() if "-" in name else prepare(name)
signal.setitimer(signal.ITIMER_REAL, 0)
print(
    json.dumps(
        dict(
            name=name,
            rows=processed,
            seconds=round(time.monotonic() - started, 3),
            **out,
        )
    ),
    flush=True,
)
