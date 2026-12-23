"""Point-query controls using SHA-256 partitions, a static dictionary and Parquet."""

import bisect
import collections
import gzip
import hashlib
import io
import signal
import sys
import time
from pathlib import Path

import orjson as js
import zstandard as zstd

from bench import population, records, stats

label = sys.argv[1]
start = time.monotonic()
count = 0


def stop(*_):
    Path(label + ".json").write_bytes(js.dumps({"cutoff": count}))
    sys.exit(124)


signal.signal(signal.SIGALRM, stop)
signal.setitimer(
    signal.ITIMER_REAL,
    js.loads(Path("reference-named-gz-1.json").read_bytes())["seconds"],
)


def hashed():
    global count
    rows = list(records())
    mod = round(2**19 * len(rows) / population)
    bins = collections.defaultdict(list)
    for r in rows:
        h = int.from_bytes(hashlib.sha256(r[0].encode()).digest()[:4], "big")
        bins[h % mod].append(r)
    sizes = []
    lengths = []
    for group in bins.values():
        raw = js.dumps(group)
        data = gzip.compress(raw, compresslevel=6, mtime=0)
        assert gzip.decompress(data) == raw
        lengths.append(len(data))
        sizes.extend([len(data)] * len(group))
        count += len(group)
    return {"bins": mod, "bytes": sum(lengths), "response": stats(sizes)}


def dictionary():
    global count
    # Train on the first 10,000 rows and evaluate only on the rest.
    it = records()
    d = zstd.train_dictionary(32768, [js.dumps(next(it)) for _ in range(10000)])
    encode = zstd.ZstdCompressor(level=3, dict_data=d).compress
    decode = zstd.ZstdDecompressor(dict_data=d).decompress
    sizes = []
    for r in it:
        raw = js.dumps(r)
        data = encode(raw)
        assert decode(data) == raw
        sizes.append(len(data))
        count += 1
    return {"bytes": sum(sizes), "response": stats(sizes)}


def parquet():
    global count
    import pyarrow as pa
    import pyarrow.parquet as pq

    width = int(label.split("-")[1])
    # Favor point access. A sorted key and a single projected binary payload.
    keys = []
    raw = []
    for r in records():
        keys.append(r[0])
        raw.append(js.dumps(r))
        count += 1
    assert sorted(keys) == keys
    table = pa.table({"cnpj": keys, "data": raw})
    path = label + ".parquet"
    pq.write_table(
        table,
        path,
        row_group_size=width,
        compression="zstd",
        use_dictionary=False,
        write_statistics=["cnpj"],
    )
    data = Path(path).read_bytes()

    class Trace(io.BytesIO):
        def read(self, n=-1):
            block = super().read(n)
            reads.append(len(block))
            return block

    totals = []
    ns = []
    queries = js.loads(Path("queries.json").read_bytes())[32:160]
    for key in queries:
        reads = []
        src = Trace(data)
        pf = pq.ParquetFile(src, pre_buffer=True)
        # Give the reader the correct row group for free after the footer.
        i = bisect.bisect_left(keys, key)
        rg = pf.read_row_group(i // width)
        assert js.loads(rg["data"][i % width].as_py())[0] == key
        totals.append(sum(reads))
        ns.append(len(reads))
    return {
        "bytes": len(data),
        "queries": len(queries),
        "reads": stats(ns),
        "response": stats(totals),
    }


out = {"hashed": hashed, "dictionary": dictionary}.get(label, parquet)()
out.update(seconds=round(time.monotonic() - start, 4), rows=count)
Path(label + ".json").write_bytes(js.dumps(out))
print(label, out, flush=True)
