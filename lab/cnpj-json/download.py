"""Fetch only the December research snapshot, with digest checks before use."""

import concurrent.futures
import hashlib
import json
import os
import subprocess
from pathlib import Path


def get(a):
    n = a["name"]
    if n.startswith("cnpj.") or not (
        n.endswith((".sqlite", ".sqlite.zst"))
        or n.startswith("estabelecimentos.sqlite.zst.part")
    ):
        return
    if Path(n).name != n:
        raise ValueError(n)
    if not os.path.isfile(n) or os.stat(n).st_size != a["size"]:
        subprocess.run(
            ["curl", "-fsSL", "--retry", "4", a["browser_download_url"], "-o", n],
            check=True,
        )
    with open(n, "rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != a["digest"][7:]:
            raise ValueError(n)
    print("ok", n, flush=True)
    if n.endswith(".zst"):
        subprocess.run(["zstd", "-dfq", n], check=True)


release = json.loads(
    subprocess.check_output(
        [
            "curl",
            "-fsSL",
            "https://api.github.com/repos/neves/cnpj/releases/tags/cnpj-2026-12",
        ]
    )
)
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(get, sorted(release["assets"], key=lambda x: -x["size"])))
subprocess.run(
    [
        "bash",
        "-eo",
        "pipefail",
        "-c",
        "cat estabelecimentos.sqlite.zst.part{1,2}of2 | zstd -dqf -o estabelecimentos.sqlite",
    ],
    check=True,
)
