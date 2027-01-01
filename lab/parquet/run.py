#!/usr/bin/env python3
"""Limite de parede em segundos. Linux, processo e filhos no mesmo grupo."""

import os
import resource
import signal
import subprocess
import sys
import time

start = time.monotonic()
p = subprocess.Popen(sys.argv[2:], start_new_session=True)
try:
    p.wait(timeout=float(sys.argv[1]))
except (subprocess.TimeoutExpired, KeyboardInterrupt):
    os.killpg(p.pid, signal.SIGKILL)
    p.wait()
    print("interrompido", flush=True)
print(
    f"{time.monotonic() - start:.3f}s maxrss={resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss} KiB"
)
sys.exit(p.returncode)
