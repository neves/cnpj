#!/usr/bin/env python3
"""Comparação posicional das 30 colunas entre dois Parquets produzidos do mesmo ZIP."""

import sys

import duckdb

con = duckdb.connect(config={"threads": 1, "memory_limit": "1200MB"})
left, right = sys.argv[1:]
for name, path in [("a", left), ("b", right)]:
    con.read_parquet(path).create_view(name)
cols = con.table("a").columns
assert cols == con.table("b").columns and len(cols) == 30
checks = ",".join(
    f'count(*) FILTER (WHERE a."{c}" IS DISTINCT FROM b."{c}")' for c in cols
)
n, *diffs = con.execute(f"SELECT count(*),{checks} FROM a POSITIONAL JOIN b").fetchone()
print(n, {k: v for k, v in zip(cols, diffs) if v})
assert n and not any(diffs)
