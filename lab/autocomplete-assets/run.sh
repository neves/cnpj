#!/usr/bin/env bash
set -eu
lab=$(cd "$(dirname "$0")" && pwd)
for mode in "$@"; do
  name="${mode%-*}"
  codec="${mode##*-}"
  start=$(date +%s%N)
  rc=0
  if [[ $codec == lib* ]]; then
    cmd=(./repack "$name" "${codec#lib}")
  else
    cmd=(node "$lab/bench.mjs" "$name" "$codec")
  fi
  timeout -s KILL 6.3s "${cmd[@]}" || rc=$?
  elapsed=$((($(date +%s%N)-start)/1000000))
  echo "$mode $elapsed ms exit=$rc" | tee -a runs.log
  awk 'NR>1 {n++;s+=$3;if($3>m)m=$3}END{print n, s/n, m}' FS=, "$mode/sizes.csv" | tee -a runs.log
  if [[ $rc != 0 && $rc != 137 ]]; then exit "$rc"; fi
done
