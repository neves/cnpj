#!/usr/bin/env bash
set -euo pipefail
sqlite3 -readonly "$1/cnaes.sqlite" "
  SELECT json_group_object(printf('%07d', codigo), descricao)
  FROM (SELECT codigo, descricao FROM cnaes ORDER BY codigo)
" > "$2/cnae.json"
