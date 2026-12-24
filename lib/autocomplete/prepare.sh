#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(realpath "$0")")/../.."
dir=$(bun -e 'console.log(JSON.parse(await Bun.file("wrangler.autocomplete.jsonc").text()).assets.directory)')
test -d "$dir"
(cd ../cnpj-client && bun test && bun run build)
(cd ../cnpj-client && bun tools/build-site.ts "$OLDPWD/$dir" client.js)
bun lib/autocomplete/check-assets.ts
