#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for direct in false true; do
  sed "s/, direct = false//;s/\bdirect\b/$direct/g" reader.mjs > "$work/client.mjs"
  bun build "$work/client.mjs" --minify > "$work/client.js"
  echo "direct=$direct"
  wc -c < "$work/client.js"
  gzip -9nc "$work/client.js" | wc -c
done
