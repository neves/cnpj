#!/usr/bin/env bash
# From the repository root. Use a private local filesystem with symlink support.
set -euo pipefail
: "${LAB:?Provide a fresh absolute path for the private work directory}"
: "${DATA:?Provide the absolute path to the December SQLite files}"
export SCRIPTS="$PWD/lab/cnpj-json" LAB DATA PYTHONDONTWRITEBYTECODE=1
umask 077
mkdir "$LAB"
uv venv --python 3.12 "$LAB/.venv"
uv pip install --python "$LAB/.venv/bin/python" -r "$SCRIPTS/requirements.txt"
export PATH="$LAB/.venv/bin:$PATH"
bun -e 'import {logradouroTypes} from "./lib/core/layout"; console.log(JSON.stringify(logradouroTypes))' > "$LAB/streets.json"
bun lib/offline/exists-build.ts "$DATA/estabelecimentos.sqlite" "$LAB/index"
cd "$LAB"
python "$SCRIPTS/census.py" "$LAB/index" > census.json
sqlite3 -readonly "$DATA/socios.sqlite" 'select cnpj_basico,count(*) as n from socios indexed by idx_socios_cnpj_basico group by cnpj_basico order by n desc limit 10' > top.txt
(cd "$DATA"; sqlite3 -readonly empresas.sqlite "ATTACH 'file:diff-naturezas-2026-11--2026-12.sqlite?mode=ro' AS n; SELECT count(*) FROM empresas WHERE natureza_juridica IN (SELECT codigo FROM n.naturezas WHERE evento=3)") > changed-labels.txt
python "$SCRIPTS/prepare.py"
python "$SCRIPTS/bench.py" reference named gz 1
python "$SCRIPTS/prepare.py" 0 60746948 23989198 18415
bash "$SCRIPTS/sweep.sh"
for n in 1024 768 1536; do python "$SCRIPTS/hybrid.py" "$n"; done
python - <<'PY'
import orjson as j,random
keys=[j.loads(b)[0] for b in open('records.ndjson','rb')]
open('queries.json','wb').write(j.dumps(random.Random(12).sample(keys,2080)))
PY
node "$SCRIPTS/http.mjs"
python "$SCRIPTS/extra.py" "$LAB/index/filiais.bin"
for m in hashed dictionary parquet-128 parquet-2048; do python "$SCRIPTS/alternatives.py" "$m"; done
python "$SCRIPTS/slots.py"
python "$SCRIPTS/collect.py" > results.json
