#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(realpath "$0")")/.."
dir=$(bun -e 'console.log(JSON.parse(await Bun.file("wrangler.autocomplete.jsonc").text()).assets.directory)')
test -d "$dir"
(cd ../cnpj-client && bun test && bun run build)
cp ../cnpj-client/dist/index.min.js "$dir/client.js"
sed 's|\./index\.min\.js|./client.js|g' ../cnpj-client/site/index.html > "$dir/index.html"
bun lib/check-autocomplete-assets.ts
