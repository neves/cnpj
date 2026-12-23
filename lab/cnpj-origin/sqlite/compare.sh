#!/usr/bin/env bash
set -euo pipefail
: "${LAB:?private cnpj-json workspace}" "${DATA:?snapshot on same disk as the temporary directory}"
src=$(realpath "$(dirname "$0")")
# Place the measured candidate files on the same volume as the monthly sources.
dest=$(mktemp -d "$DATA/.materialized.XXXXXX")
trap 'rm -rf "$dest"' EXIT
mkdir "$dest/sqlite-lab"
cp -r "$LAB"/sqlite-lab/{keys.json,dict.bin,*-int} "$dest/sqlite-lab/"
sync -f "$dest"
LAB="$dest" MODES=cold FORMATS="live raw-16384-0-int gz-4096-0-int gz-4096-1-int gz-4096-2-int gz-16384-0-int dict-4096-0-int dict-16384-0-int" bash "$src/run.sh"
