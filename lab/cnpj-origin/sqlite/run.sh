#!/usr/bin/env bash
set -euo pipefail
: "${LAB:?private cnpj-json workspace}" "${DATA:?full SQLite snapshot}"
src=$(realpath "$(dirname "$0")")
dir="$LAB/sqlite-lab"
work=$(mktemp -d)
unit=
cleanup() {
  if [[ -n $unit ]]; then systemctl --user stop "$unit" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
i=0
for repeat in ${TRIALS:-1 2};do
  for mode in ${MODES:-random hot};do
    formats=(live raw-16384-0-int gz-4096-0-int gz-4096-1-int gz-4096-2-int gz-16384-0-int dict-4096-0-int dict-4096-2-int)
    if [[ -n ${FORMATS:-} ]]; then read -ra formats <<< "$FORMATS"; fi
    if [[ $repeat == 2 ]]; then mapfile -t formats < <(printf '%s\n' "${formats[@]}" | tac); fi
    for fmt in "${formats[@]}"; do
      if [[ $mode == cold ]]; then
        folder=$dir
        if [[ $fmt == live ]]; then folder=$DATA; fi
        python "$src/cache.py" "$folder" "$fmt"
      fi
      i=$((i+1))
      unit="cnpj-db-$$-$i"
      systemd-run --user --quiet --collect --unit="$unit" --working-directory="$dir" \
        -p MemoryMax=640M -p MemorySwapMax=0 -p CPUQuota=12.5% -p RuntimeMaxSec=6s \
        -p StandardOutput="file:$work/$i" "$(command -v bun)" "$src/serve.ts" "$dir" "$fmt" "$DATA"
      for j in {1..50}; do
        if grep -qs '^http' "$work/$i"; then break; fi
        sleep 0.02
      done
      url=$(head -1 "$work/$i")
      [[ $url == http://127.0.0.1:* ]]
      cg="/sys/fs/cgroup$(systemctl --user show "$unit" -p ControlGroup --value)"
      timeout 5s bun "$src/load.ts" "$dir" "$url" "$fmt" "$mode" "$repeat" |
        jq -c --argjson peak "$(cat "$cg/memory.peak")" '.+{startup:$peak}' > "$work/r"
      jq -c --argjson peak "$(cat "$cg/memory.peak")" '.+{peak:$peak}' "$work/r"
      systemctl --user stop "$unit"
      unit=
    done
  done
done
