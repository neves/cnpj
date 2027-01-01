#!/usr/bin/env python3
"""Materializa a base de teste ordenada do SQLite WITHOUT ROWID. Verifique a ordem com scan-cnpj."""

import pathlib
import sys
import time

import duckdb

source, dest = sys.argv[1:]
assert pathlib.Path(source).is_file() and not pathlib.Path(dest).exists()
con = duckdb.connect(config={"threads": 1, "memory_limit": "1500MB"})
con.execute("LOAD sqlite; SET sqlite_all_varchar=true")
start = time.monotonic()
# As colunas da tabela não têm tipo declarado. Preservar vazios e zeros nos textos.
rows = con.execute(
    """
COPY (
    SELECT * REPLACE (cnpj_basico::INTEGER AS cnpj_basico, cnpj_ordem::INTEGER AS cnpj_ordem)
    FROM sqlite_scan(?, 'estabelecimentos')
    WHERE regexp_full_match(cnpj_basico, '[0-9]{1,8}')
      AND regexp_full_match(cnpj_ordem, '[0-9]{1,4}')
) TO ? (FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 1, ROW_GROUP_SIZE 131072)
""",
    [source, dest],
).fetchone()
print(rows, time.monotonic() - start, pathlib.Path(dest).stat().st_size)
