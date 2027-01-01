#!/usr/bin/env python3
"""Teste em uma partição. Não resolve conflitos entre ZIPs."""

import os
import pathlib
import re
import subprocess
import sys
import time
import zipfile

import duckdb

mode, archive, output = sys.argv[1:]
assert not pathlib.Path(output).exists()
layout = pathlib.Path("lib/core/layout.ts").read_text()
names = re.search(r'estabelecimentos:\s*"([^"]+)"', layout)[1]
with zipfile.ZipFile(archive) as z:
    [member] = z.namelist()
if mode == "rust":
    subprocess.run(
        [
            str(pathlib.Path.home() / ".cache/cnpj-pq-target/release/import-cnpj"),
            archive,
            output,
            names,
        ],
        check=True,
    )
    sys.exit()
con = duckdb.connect(
    config={
        "threads": 1,
        "memory_limit": os.getenv("PQ_MEMORY", "1500MB"),
        "temp_directory": str(pathlib.Path(output).parent / "spill-zip"),
    }
)
con.execute("LOAD encodings")
schema = dict.fromkeys(names.split(), "VARCHAR")
if mode == "zipfs":
    con.execute("LOAD zipfs")
    path = f"zip://{archive}/{member}"
elif mode != "pipe":
    raise ValueError(mode)
start = time.monotonic()
if mode == "pipe":
    proc = subprocess.Popen(["unzip", "-p", archive], stdout=subprocess.PIPE)
    path = f"/dev/fd/{proc.stdout.fileno()}"
con.execute(
    f"""
CREATE TEMP TABLE stage AS
SELECT * REPLACE(cnpj_basico::INTEGER AS cnpj_basico, cnpj_ordem::INTEGER AS cnpj_ordem)
FROM read_csv(?, header=false, auto_detect=false, delim=';', quote='"', escape='"',
              encoding='8859_1', columns={schema}, nullstr='__NULL_PQ_9035__', parallel=false)
WHERE regexp_full_match(cnpj_basico,'[0-9]{{8}}') AND regexp_full_match(cnpj_ordem,'[0-9]{{4}}')
""",
    [path],
)
if mode == "pipe":
    assert proc.wait() == 0
print(
    "staging",
    con.execute("select count(*) from stage").fetchone(),
    time.monotonic() - start,
    flush=True,
)
con.execute(
    """COPY (SELECT * FROM stage ORDER BY cnpj_basico,cnpj_ordem,cnpj_dv)
 TO ? (FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 1, ROW_GROUP_SIZE 131072)""",
    [output],
)
print(mode, time.monotonic() - start, pathlib.Path(output).stat().st_size)
