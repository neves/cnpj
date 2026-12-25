"""National occupancy and monthly invalidation before catalog-description changes."""

import collections
import json
import os
import sqlite3
import struct
import sys
from pathlib import Path

base = Path(sys.argv[1])
data = Path(os.environ["DATA"])
bits = (base / "cnpj.bitmap").read_bytes()
branches = (base / "filiais.bin").read_bytes()
offsets = struct.unpack_from("<100001I", branches)
common = set()
changed = set()
roots = set()
for table in ["empresas", "socios", "simples", "estabelecimentos"]:
    db = sqlite3.connect(
        next(data.glob("diff-" + table + "-*.sqlite")).as_uri() + "?mode=ro", uri=True
    )
    if table == "estabelecimentos":
        for r, o, d in db.execute(
            "SELECT cnpj_basico,cnpj_ordem,cnpj_dv FROM estabelecimentos WHERE evento<>3 AND cnpj_basico NOT GLOB '*[^0-9]*' AND cnpj_ordem NOT GLOB '*[^0-9]*'"
        ):
            roots.add(r)
            changed.add((r, o, d))
    else:
        common.update(
            r for (r,) in db.execute("SELECT DISTINCT cnpj_basico FROM " + table + " WHERE cnpj_basico NOT GLOB '*[^0-9]*'")
        )
    db.close()
roots.update(common)
existing = collections.Counter()
for i in range(100000):
    for p in range(offsets[i], offsets[i + 1], 3):
        k = int.from_bytes(branches[p : p + 3], "little")
        existing[i * 1000 + k // 10000] += 1


def primary(r):
    return bits[r // 8] >> (r % 8) & 1


out = {
    "changed_roots": len(roots),
    "shared_roots": len(common),
    "changes": len(changed),
    "individual_touched": sum(existing[r] + primary(r) for r in common)
    + sum(r not in common for r, o, d in changed),
    "top_root": existing.most_common(1),
    "establishments": int.from_bytes(bits, "little").bit_count()
    + sum(existing.values()),
    "unique_roots": int.from_bytes(bits, "little").bit_count()
    + sum(not primary(r) for r in existing),
}
for w in [8, 16, 32, 64, 80, 96, 100, 112, 128, 256, 512, 1024, 2048, 8192, 65536]:
    present = bytearray((100000000 + w - 1) // w)
    stride = w // 8
    for i in range(len(present)):
        present[i] = (
            any(bits[i * stride : (i + 1) * stride])
            if w % 8 == 0
            else bool(
                int.from_bytes(bits[i * w // 8 : (i * w + w + 7) // 8], "little")
                >> (i * w % 8)
                & ((1 << w) - 1)
            )
        )
    for r in existing:
        present[r // w] = 1
    out[w] = [sum(present), len({r // w for r in roots})]
print(json.dumps(out, indent=1))
