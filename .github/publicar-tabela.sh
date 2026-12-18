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
zip_prefix=
case "$table" in
  cnaes) zip=Cnaes.zip ;;
  empresas) zip_prefix=Empresas ;;
  municipios) zip=Municipios.zip ;;
  qualificacoes) zip=Qualificacoes.zip ;;
  motivos) zip=Motivos.zip ;;
  naturezas) zip=Naturezas.zip ;;
  paises) zip=Paises.zip ;;
  simples) zip=Simples.zip ;;
  socios) zip_prefix=Socios ;;
  *) echo "Tabela inválida: $table" >&2; exit 1 ;;
esac

tag="cnpj-$month"
title="CNPJ — $month"
filename="$table.sqlite"
step() {
  local label=$1 status=0 TIMEFORMAT
  shift
  printf '>> %s\n' "$label" >&2
  time {
    if "$@"; then
      TIMEFORMAT="OK ${label//%/%%} (%3Rs)"
    else
      status=$?
      TIMEFORMAT="ERRO ${label//%/%%} (%3Rs, código $status)"
    fi
  }
  return "$status"
}

check_release() {
  local result
  if ! result=$(gh release view "$tag" -R "$repo" --json name,isDraft,assets 2>&1); then
    if [[ $result == 'release not found' ]]; then
      release_exists=false
      return
    fi
    printf '%s\n' "$result" >&2
    return 1
  fi
  if jq -e '.isDraft' <<< "$result" > /dev/null; then
    echo "A competência $month possui um release em rascunho." >&2
    return 1
  fi
  if jq -e --arg file "$filename" 'any(.assets[]; .name == $file or
    .name == ($file + ".zst") or (.name | startswith($file + ".zst.part")))' \
    <<< "$result" > /dev/null; then
    echo "A tabela $table já está anexada ao release $tag." >&2
    return 1
  fi
  release_exists=true
  release_title=$(jq -r .name <<< "$result")
}

step "Consultar release $tag e verificar $filename" check_release
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mirror=${CNPJ_MIRROR_URL:-https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos}
mirror=${mirror%/}
step "Baixar a listagem do espelho" curl -fsSL --retry 3 "$mirror/" -o "$work/listagem.html"
release=$(step "Localizar a publicação de $month" python3 - "$month" "$work/listagem.html" <<'PY'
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
release_url="${mirror}/${release}"
if [[ -n $zip_prefix ]]; then
  zip_url=$release_url
  mkdir "$work/zips"
  for partition in {0..9}; do
    zip="$zip_prefix$partition.zip"
    printf '%s%s\n  out=%s\n' "$release_url" "$zip" "$zip"
  done > "$work/downloads.txt"
  step "Baixar os dez ZIPs de $table (até 8 em paralelo)" aria2c --no-conf \
    --input-file="$work/downloads.txt" --dir="$work/zips" --max-concurrent-downloads=8 \
    --split=1 --auto-file-renaming=false --file-allocation=none \
    --max-tries=4 --retry-wait=2 --summary-interval=0
  root=$(cd "$(dirname "$0")/.." && pwd)
  step "Importar os dez ZIPs de $table e construir o SQLite definitivo" \
    env CNPJ_LOG=console CNPJ_NATIVE_IMPORT=1 CNPJ_NATIVE_HASH=0 \
    bash "$root/mise-tasks/base/importar" "$work/zips" "$work/sqlite"
  database="$work/sqlite/$filename"
  integrity=$(step "Validar o SQLite de $table" sqlite3 -batch -bail -readonly "$database" 'PRAGMA quick_check;')
  [[ $integrity == ok ]] || { printf '%s\n' "$integrity" >&2; exit 1; }
  rows=$(step "Contar as linhas de $table" sqlite3 -batch -bail -readonly "$database" "SELECT count(*) FROM $table;")
  expected=$(step "Conferir os dez ZIPs no manifesto de importação" \
    sqlite3 -batch -bail -readonly "$work/sqlite/_cnpj_import.sqlite" \
    "SELECT sum(rows) FROM _cnpj_import WHERE done=1 HAVING count(*)=10;")
  if [[ $table == empresas && -n $expected ]]; then
    removed=$(step "Consultar duplicatas removidas de empresas" \
      sqlite3 -batch -bail -readonly "$work/sqlite/_cnpj_import.sqlite" \
      'SELECT removed FROM _cnpj_transform WHERE version=4;')
    [[ $removed =~ ^[0-9]+$ ]] || { echo "Auditoria de empresas ausente." >&2; exit 1; }
    expected=$((expected - removed))
  fi
  if [[ $rows == 0 || $rows != "$expected" ]]; then
    echo "A contagem de $table diverge do manifesto: $rows de $expected." >&2
    exit 1
  fi
else
  zip_url="${release_url}${zip}"
  step "Baixar $zip_url" curl -fsSL --retry 3 "$zip_url" -o "$work/$zip"
  database="$work/$filename"
rows=$(step "Importar $zip para $filename" python3 - "$table" "$work/$zip" "$database" <<'PY'
import csv
import io
import sqlite3
import sys
import time
import zipfile
from contextlib import closing, contextmanager

@contextmanager
def step(label):
    print(f">> {label}", file=sys.stderr, flush=True)
    started = time.monotonic()
    status = "ERRO"
    try:
        yield
        status = "OK"
    finally:
        print(f"{status} {label} ({time.monotonic() - started:.3f}s)", file=sys.stderr, flush=True)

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
            with step("Carregar CSV de Simples no staging"):
                db.executemany("INSERT INTO staging VALUES (?, ?, ?, ?, ?, ?, ?)", simples_rows(reader))
            with step("Ordenar e gravar a tabela definitiva de Simples"):
                db.execute(f"CREATE TABLE simples ({columns}, PRIMARY KEY (cnpj_basico)) WITHOUT ROWID")
                count = db.execute("INSERT INTO simples SELECT * FROM staging ORDER BY cnpj_basico").rowcount
        else:
            db.execute(f"CREATE TABLE {table} (codigo, descricao)")
            count = db.executemany(f"INSERT INTO {table} VALUES (?, ?)", domain_rows(reader)).rowcount
        with step("Validar a integridade do SQLite (quick_check)"):
            if not count or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise SystemExit(f"Banco inválido ou vazio: {table}")
print(count)
PY
)
fi
printf '%s contém %s linhas (%s bytes)\n' "$filename" "$rows" "$(wc -c < "$database")"

asset="$database"
if [[ $table == simples || -n $zip_prefix ]]; then
  asset="$database.zst"
  step "Compactar $filename com Zstd nível 3" zstd -q -3 -T2 --check -o "$asset" -- "$database"
  step "Conferir a cópia compactada" bash -o pipefail -c 'zstd -qdc -- "$1" | cmp - "$2"' verify "$asset" "$database"
  printf '%s contém %s bytes\n' "${asset##*/}" "$(wc -c < "$asset")"
fi

step "Revalidar o release antes do envio" check_release
if [[ $release_exists == true ]]; then
  step "Enviar ${asset##*/} ao release $tag" gh release upload "$tag" -R "$repo" "$asset"
  if [[ $release_title == "$title — Qualificações" ]]; then
    step "Atualizar o título do release $tag" gh release edit "$tag" -R "$repo" --title "$title"
  fi
else
  step "Criar o release $tag e enviar ${asset##*/}" gh release create "$tag" -R "$repo" --target "$commit" --latest=false \
    --title "$title" \
    --notes "Tabela $table do CNPJ para $month ($rows linhas). [Dados de origem]($zip_url)" \
    "$asset"
fi
