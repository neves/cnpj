#!/usr/bin/env python3
"""Executar da raiz do projeto. Solicita descarte apenas do cache do arquivo sendo medido."""

import os
import subprocess
import sys
from pathlib import Path

reader = Path.home() / ".cache/cnpj-pq-target/release/scan-cnpj"
path, width, rows = sys.argv[1:]
with open(path, "rb") as f:
    os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
limit = {"2": "43.82", "10": "54.53"}[width]
result = subprocess.run(
    [sys.executable, "lab/parquet/run.py", limit, reader, path, width, rows],
    check=False,
)
sys.exit(result.returncode)
