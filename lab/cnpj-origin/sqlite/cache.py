"""Request eviction of lab files only. Never drop the machine-wide page cache."""

import os
import sys
from pathlib import Path

folder = Path(sys.argv[1])
tables = "empresas estabelecimentos socios simples".split()
files = (
    [folder / (t + ".sqlite") for t in tables]
    if sys.argv[2] == "live"
    else list((folder / sys.argv[2]).glob("*data.sqlite"))
)
assert files
for filename in files:
    with filename.open("rb") as f:
        os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
