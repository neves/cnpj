#!/usr/bin/env bash
# LAB is the completed private workspace of lab/cnpj-json/run.sh.
set -euo pipefail
: "${LAB:?Set LAB}" "${DATA:?Set DATA to the same December release}"
export LAB DATA
src=$(realpath "$(dirname "$0")")
export PATH="$LAB/.venv/bin:$PATH"
umask 077
mkdir "$LAB/sqlite-lab"
cd "$LAB/sqlite-lab"
for name in raw raw-4096-0-int raw-16384-0-int gz gz-4096-0-int gz-16384-0-int \
  gz-4096-2-int dict dict-4096-0-int dict-16384-0-int dict-4096-2-int \
  dict-4096-1-int gz-4096-0-text raw-4096-0-text dict-4096-0-text gz-4096-1-int; do
  python "$src/build.py" "$name" | tee -a build.jsonl
done
bash "$src/run.sh" | tee http.jsonl
bash "$src/compare.sh" | tee cold.jsonl
for name in *-int *-text; do
  python "$src/pages.py" "$name" | tee -a pages.jsonl
done
for name in *-int *-text; do
  bun "$src/verify.ts" "$PWD" "$name" | tee -a checks.jsonl
done
