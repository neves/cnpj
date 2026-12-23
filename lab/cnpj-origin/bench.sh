#!/usr/bin/env bash
set -euo pipefail
: "${DATA:?SQLite folder}" "${INDEX:?December 2026 numeric existence indexes}"
base="$PWD/lab/cnpj-origin"
unit="cnpj-lab-$$"
work=$(mktemp -d)
cleanup() {
  systemctl --user stop "$unit" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
for mode in ${MODES:-random hot limited}; do
  unit="cnpj-lab-$$-$mode"
  rate=100000
  if [[ $mode == limited ]]; then rate=50; fi
  systemd-run --user --quiet --collect --unit="$unit" --working-directory="$PWD" \
    -p MemoryMax=640M -p MemorySwapMax=0 -p CPUQuota=12.5% -p RuntimeMaxSec=10s \
    -p StandardOutput="file:$work/url" --setenv="ORIGIN_RPS=$rate" --setenv=PORT=0 \
    "$(command -v bun)" "${SERVER:-$base/server.ts}" "$DATA" 2026-12
  for i in {1..60}; do
    if grep -qs '^http' "$work/url"; then break; fi
    sleep 0.05
  done
  url=$(head -1 "$work/url")
  [[ $url == http://127.0.0.1:* ]]
  cg="/sys/fs/cgroup$(systemctl --user show "$unit" -p ControlGroup --value)"
  echo "$mode"
  timeout 9s bun "$base/traffic.ts" "$url" "$INDEX" "$mode" 4
  echo "peak $(cat "$cg/memory.peak")"
  grep -E '^(anon|file) ' "$cg/memory.stat"
  grep -E '^(usage_usec|nr_throttled)' "$cg/cpu.stat"
  if [[ -r "$cg/io.stat" ]]; then cat "$cg/io.stat"; fi
  systemctl --user stop "$unit"
  rm -f "$work/url"
done
