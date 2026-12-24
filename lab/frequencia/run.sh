#!/usr/bin/env bash
# Run from the repository root. All source databases are opened read-only.
set -euo pipefail
snapshot=${1:-tmp/json-lab-202612}
history=${2:-data/diffs}
dest=${3:-docs/reports/frequencia-2026-12}
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
g++ -O3 -std=c++17 -Wall -Wextra lab/frequencia/scan.cpp -lsqlite3 -o "$work/scan"
for table in empresas estabelecimentos simples socios; do
  echo "$table" >> "$work/counts.txt"
  sqlite3 -readonly "$snapshot/$table.sqlite" "SELECT count(*) FROM $table" >> "$work/counts.txt"
  "$work/scan" "$table" "$history/${table}_historico.sqlite" "$snapshot" > "$work/$table.csv"
done
python3 lab/frequencia/report.py "$history" "$snapshot" "$work" "$dest"

g++ -O3 -std=c++17 -Wall -Wextra lab/frequencia/mei.cpp -lsqlite3 -o "$work/mei"
"$work/mei" "$snapshot" "$history" > "$work/razao-social-mei.csv"
cp "$work/razao-social-mei.csv" "$dest/"
