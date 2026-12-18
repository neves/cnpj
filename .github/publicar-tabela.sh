#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

month=${1:-}
table=${2:?Tabela obrigatória}
repo=${3:?Repositório GitHub obrigatório}
commit=${4:?Commit obrigatório}
if [[ ! $month =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]]; then
  echo "Competência inválida. Use YYYY-MM." >&2
  exit 1
fi
case "$table" in
  cnaes) zip=Cnaes.zip ;;
  municipios) zip=Municipios.zip ;;
  qualificacoes) zip=Qualificacoes.zip ;;
  motivos) zip=Motivos.zip ;;
  naturezas) zip=Naturezas.zip ;;
  paises) zip=Paises.zip ;;
  simples) zip=Simples.zip ;;
  *) echo "Tabela inválida: $table" >&2; exit 1 ;;
esac

tag="cnpj-$month"
title="CNPJ — $month"
filename="$table.sqlite"
check_release() {
  local result
  if ! result=$(gh release view "$tag" -R "$repo" --json name,isDraft,assets 2>&1); then
    if [[ $result == 'release not found' ]]; then
      release_exists=false
      return
    fi
    printf '%s\n' "$result" >&2
    exit 1
  fi
  if jq -e '.isDraft' <<< "$result" > /dev/null; then
    echo "A competência $month possui um release em rascunho." >&2
    exit 1
  fi
  if jq -e --arg file "$filename" 'any(.assets[]; .name == $file or
    .name == ($file + ".zst") or (.name | startswith($file + ".zst.part")))' \
    <<< "$result" > /dev/null; then
    echo "A tabela $table já está anexada ao release $tag." >&2
    exit 1
  fi
  release_exists=true
  release_title=$(jq -r .name <<< "$result")
}

check_release
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mirror=${CNPJ_MIRROR_URL:-https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos}
mirror=${mirror%/}
curl -fsSL --retry 3 "$mirror/" -o "$work/listagem.html"
release=$(python3 - "$month" "$work/listagem.html" <<'PY'
import re
import sys
from pathlib import Path

month, path = sys.argv[1:]
links = re.findall(r"""href=["']([^"']+)["']""", Path(path).read_text())
days = sorted(link for link in links if re.fullmatch(re.escape(month) + r"-\d{2}/", link))
if not days:
    raise SystemExit(f"Competência ausente no espelho: {month}")
print(days[-1])
PY
)
zip_url="${mirror}/${release}${zip}"
curl -fsSL --retry 3 "$zip_url" -o "$work/$zip"
database="$work/$filename"
rows=$(python3 - "$table" "$work/$zip" "$database" <<'PY'
import csv
import io
import sqlite3
import sys
import zipfile
from contextlib import closing

def numeric(value):
    return int(value) if len(value) <= 18 and value.isascii() and value.isdecimal() else value

def simples_rows(reader):
    flags = {"S": 1, "N": 0}
    for row in reader:
        root, simples, ing, leave, mei, mei_ing, mei_leave = (part.rstrip("\0") for part in row)
        yield (numeric(root), flags.get(simples, simples), numeric(ing), numeric(leave),
               flags.get(mei, mei), numeric(mei_ing), numeric(mei_leave))

def domain_rows(reader):
    for code, description in reader:
        yield numeric(code.rstrip("\0")), description.rstrip("\0")

table, archive, database = sys.argv[1:]
with zipfile.ZipFile(archive) as zip_file:
    members = [member for member in zip_file.infolist() if not member.is_dir()]
    if len(members) != 1:
        raise SystemExit(f"Esperado um CSV em {archive}")
    with (io.TextIOWrapper(zip_file.open(members[0]), encoding="latin-1", newline="") as source,
          closing(sqlite3.connect(database)) as db, db):
        reader = csv.reader(source, delimiter=";", strict=True)
        if table == "simples":
            columns = ("cnpj_basico, opcao_simples, data_opcao_simples, data_exclusao_simples, "
                       "opcao_mei, data_opcao_mei, data_exclusao_mei")
            db.execute("PRAGMA page_size=16384")
            db.execute("PRAGMA temp_store=FILE")
            db.execute(f"CREATE TEMP TABLE staging ({columns})")
            db.executemany("INSERT INTO staging VALUES (?, ?, ?, ?, ?, ?, ?)", simples_rows(reader))
            db.execute(f"CREATE TABLE simples ({columns}, PRIMARY KEY (cnpj_basico)) WITHOUT ROWID")
            count = db.execute("INSERT INTO simples SELECT * FROM staging ORDER BY cnpj_basico").rowcount
        else:
            db.execute(f"CREATE TABLE {table} (codigo, descricao)")
            count = db.executemany(f"INSERT INTO {table} VALUES (?, ?)", domain_rows(reader)).rowcount
        if not count or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise SystemExit(f"Banco inválido ou vazio: {table}")
print(count)
PY
)

asset="$database"
if [[ $table == simples ]]; then
  asset="$database.zst"
  zstd -q -3 -T2 --check -o "$asset" -- "$database"
  zstd -qdc -- "$asset" | cmp - "$database"
fi

check_release
if [[ $release_exists == true ]]; then
  gh release upload "$tag" -R "$repo" "$asset"
  if [[ $release_title == "$title — Qualificações" ]]; then
    gh release edit "$tag" -R "$repo" --title "$title"
  fi
else
  gh release create "$tag" -R "$repo" --target "$commit" --latest=false \
    --title "$title" \
    --notes "Tabela $table do CNPJ para $month ($rows linhas). [ZIP de origem]($zip_url)" \
    "$asset"
fi
