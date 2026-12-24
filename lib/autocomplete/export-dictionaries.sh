#!/usr/bin/env bash
set -euo pipefail
src=$1
dest=$2
export_dictionary() {
  local table=$1 file=$2 width=$3
  sqlite3 -readonly "$src/$table.sqlite" "
    SELECT json_group_object(printf('%0${width}d', codigo), descricao)
    FROM (SELECT codigo, descricao FROM $table ORDER BY codigo)
  " > "$dest/$file.json"
}

export_dictionary cnaes cnae 7
export_dictionary naturezas natureza 4
bun "$(dirname "$0")/../municipios/exportar.ts" "$src/municipios.sqlite" "$dest/municipio.json"
export_dictionary paises pais 3
export_dictionary motivos motivo 2
export_dictionary qualificacoes qualificacao 2
