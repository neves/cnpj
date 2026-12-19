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
  estabelecimentos) zip_prefix=Estabelecimentos ;;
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
bitmap_filename=cnpj.bitmap.zst
max_asset_bytes=1916238762
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/.github/cnpj-release-common.sh"
monthly_id=${CNPJ_MONTHLY_RELEASE_ID:-}

check_release() {
  local result matches bitmap_exists=false fields=name,isDraft,assets
  local -a required=()
  company_asset=
  table_complete=false
  if [[ -n $monthly_id ]]; then fields+=,databaseId,body; fi
  if ! result=$(gh release view "$tag" -R "$repo" --json "$fields" 2>&1); then
    if [[ $result == 'release not found' && -z $monthly_id ]]; then
      release_exists=false
      release_assets='[]'
      return
    fi
    printf '%s\n' "$result" >&2
    return 1
  fi
  if [[ -n $monthly_id ]]; then
    if [[ $(jq -r .databaseId <<< "$result") != "$monthly_id" ||
      $(jq -r .body <<< "$result") != "$(monthly_notes "${CNPJ_MONTHLY_SOURCE:?Origem mensal obrigatória}")" ]]; then
      echo "O release $tag diverge da preparação mensal." >&2
      return 1
    fi
  elif jq -e '.isDraft' <<< "$result" > /dev/null; then
    echo "A competência $month possui um release em rascunho." >&2
    return 1
  fi
  release_assets=$(jq --arg file "$filename" --arg bitmap "$bitmap_filename" --arg table "$table" \
    '[.assets[] | select(.name == $file or .name == ($file + ".zst") or
    (.name | startswith($file + ".zst.part")) or ($table == "empresas" and .name == $bitmap))]' <<< "$result")
  matches=$(jq --arg bitmap "$bitmap_filename" '[.[] | select(.name != $bitmap)] | length' <<< "$release_assets")
  if jq -e --arg bitmap "$bitmap_filename" 'any(.[]; .name == $bitmap)' <<< "$release_assets" > /dev/null; then
    bitmap_exists=true
  fi
  if [[ -n $monthly_id ]]; then
    mapfile -t required < <(table_assets "$table")
    if [[ $table == empresas ]] &&
      { [[ $bitmap_exists == true ]] || jq -e '.isDraft' <<< "$result" > /dev/null; }; then
      required+=("$bitmap_filename")
    fi
    if require_assets "$release_assets" "${required[@]}" 2> /dev/null; then
      table_complete=true
      release_exists=true
      return
    fi
    if ! jq -e '.isDraft' <<< "$result" > /dev/null; then
      echo "O release publicado $tag está incompleto para $table." >&2
      return 1
    fi
  fi
  if [[ $table == estabelecimentos && $matches == 1 ]] &&
    jq -e --arg file "$filename" '.[0].name == ($file + ".zst.part1of2") or
      .[0].name == ($file + ".zst.part2of2")' <<< "$release_assets" > /dev/null; then
    echo "Conferindo parte já anexada ao release $tag após a compactação." >&2
  elif [[ $table == empresas && $matches == 1 && $bitmap_exists == false ]]; then
    company_asset=$(jq -ce --arg file "$filename" '.[] |
      select((.name == $file or .name == ($file + ".zst")) and .state == "uploaded") |
      {name,size,digest}' <<< "$release_assets") || {
      echo "O release $tag não contém o SQLite de empresas em um único anexo válido." >&2
      return 1
    }
  elif (( matches > 0 )); then
    echo "A tabela $table já está anexada ao release $tag." >&2
    return 1
  fi
  release_exists=true
  release_title=$(jq -r .name <<< "$result")
}

check_asset() {
  local name=${1##*/} size hash
  size=$(stat -c %s "$1") || return
  hash=$(sha256sum -- "$1") || return
  release_asset_matches "$release_assets" "$name" "$size" "sha256:${hash%% *}"
}

pack_bitmap() {
  step "Compactar cnpj.bitmap" zstd -q -3 --check -o "$2" -- "$1"
  step "Conferir o bitmap compactado" bash -o pipefail -c \
    'zstd -qdc -- "$1" | cmp - "$2"' verify "$2" "$1"
}

verify_published_assets() {
  release_assets=$(step "Consultar os anexos publicados" gh release view "$tag" -R "$repo" --json assets --jq '.assets')
  local asset
  for asset in "$@"; do
    step "Conferir SHA-256 de ${asset##*/} no GitHub" check_asset "$asset"
  done
}

step "Consultar release $tag e verificar $filename" check_release
if [[ $table_complete == true ]]; then
  echo "Anexos de $table já conferidos no release $tag."
  exit 0
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
bitmap_asset="$work/$bitmap_filename"
if [[ -n $company_asset ]]; then
  source_asset=$company_asset
  source_name=$(jq -r .name <<< "$source_asset")
  step "Baixar $source_name do release $tag" gh release download "$tag" -R "$repo" \
    --pattern "$source_name" --dir "$work"
  step "Conferir SHA-256 do SQLite baixado" check_asset "$work/$source_name"
  if [[ $source_name == *.zst ]]; then
    step "Extrair $filename" zstd -qd -o "$work/$filename" -- "$work/$source_name"
  fi
  if step "Gerar cnpj.bitmap a partir do SQLite publicado" env CNPJ_LOG=console \
    bun "$root/mise-tasks/raizes/gerar-bitmap.ts" "$month" "$work"; then
    :
  else
    status=$?
    if [[ -n $monthly_id && $status == 3 ]]; then exit 0; fi
    exit "$status"
  fi
  pack_bitmap "$work/cnpj.bitmap" "$bitmap_asset"
  step "Revalidar o release antes do envio" check_release
  if [[ $company_asset != "$source_asset" ]]; then
    echo "O SQLite de empresas mudou durante a geração do bitmap." >&2
    exit 1
  fi
  step "Enviar $bitmap_filename ao release $tag" gh release upload "$tag" -R "$repo" "$bitmap_asset"
  verify_published_assets "$bitmap_asset"
  exit
fi
if [[ -z $monthly_id ]]; then
  release_url=$(resolve_source "$month" "$work/listagem.html")
else
  release_url=${CNPJ_MONTHLY_SOURCE:?Origem mensal obrigatória}
fi
if [[ -n $zip_prefix ]]; then
  cleanup_pid=
  if [[ $table == estabelecimentos && ${CNPJ_FREE_RUNNER_SPACE:-0} == 1 ]]; then
    step "Liberar espaço para a carga de estabelecimentos" free_runner_space &
    cleanup_pid=$!
  fi
  zip_url=$release_url
  mkdir "$work/zips"
  partitions=({0..9})
  if [[ $table == estabelecimentos && $month == 2024-12 ]]; then
    # A partição 3 disponível para esta competência pertence a outubro.
    unset 'partitions[3]'
  fi
  for partition in "${partitions[@]}"; do
    zip="$zip_prefix$partition.zip"
    printf '%s%s\n  out=%s\n' "$release_url" "$zip" "$zip"
  done > "$work/downloads.txt"
  partition_count=${#partitions[@]}
  download_zips() {
    timeout -k 10s 4m aria2c --no-conf \
      --input-file="$1" --save-session="$work/pending.txt" --dir="$work/zips" \
      --max-concurrent-downloads=8 --continue=true --split=1 \
      --auto-file-renaming=false --file-allocation=none --lowest-speed-limit=256K \
      --connect-timeout=15 --timeout=30 --max-tries=4 --retry-wait=2 --summary-interval=0
  }
  if step "Baixar $partition_count ZIPs de $table (até 8 em paralelo)" download_zips "$work/downloads.txt"; then
    :
  else
    status=$?
    if [[ ! -s $work/pending.txt ]]; then exit "$status"; fi
    mv -- "$work/pending.txt" "$work/retry.txt"
    step "Retomar ZIPs pendentes de $table" download_zips "$work/retry.txt"
  fi
  echo "Download de $table: $(wc -c -- "$work/zips/"*.zip | awk 'END {print $1}') bytes"
  if [[ -n $cleanup_pid ]]; then
    wait "$cleanup_pid"
    df -h "$work"
  fi
  step "Importar $partition_count ZIPs de $table e construir o SQLite definitivo" \
    env CNPJ_LOG=console CNPJ_NATIVE_IMPORT=1 CNPJ_NATIVE_HASH=0 CNPJ_DEFER_ESTABLISHMENT_HASH=1 \
    bash "$root/mise-tasks/base/importar" "$work/zips" "$work/sqlite"
  rm -rf -- "$work/zips"
  database="$work/sqlite/$filename"
  if [[ $table == estabelecimentos ]]; then
    original_database=$database
    database="$work/sqlite/estabelecimentos-vacuum.sqlite"
    (
      cd "$work/sqlite"
      step "Reconstruir $filename com VACUUM INTO e páginas de 32 KiB" \
        sqlite3 -batch -bail -readonly "$original_database" \
        'PRAGMA page_size=32768;' "VACUUM INTO 'estabelecimentos-vacuum.sqlite';"
    )
    page_size=$(sqlite3 -batch -bail -readonly "$database" 'PRAGMA page_size;')
    [[ $page_size == 32768 ]] || { echo "Tamanho de página inesperado: $page_size." >&2; exit 1; }
    printf 'SQLite antes do VACUUM INTO: %s bytes. Depois: %s bytes.\n' \
      "$(stat -c %s "$original_database")" "$(stat -c %s "$database")"
  fi
  integrity=$(step "Validar o SQLite de $table" sqlite3 -batch -bail -readonly "$database" 'PRAGMA quick_check;')
  [[ $integrity == ok ]] || { printf '%s\n' "$integrity" >&2; exit 1; }
  rows=$(step "Contar as linhas de $table" sqlite3 -batch -bail -readonly "$database" "SELECT count(*) FROM $table;")
  expected=$(step "Conferir $partition_count ZIPs no manifesto de importação" \
    sqlite3 -batch -bail -readonly "$work/sqlite/_cnpj_import.sqlite" \
    "SELECT sum(rows) FROM _cnpj_import WHERE done=1 HAVING count(*)=$partition_count;")
  transform_version=
  case "$table" in
    empresas) transform_version=4 ;;
    estabelecimentos) transform_version=5 ;;
  esac
  if [[ -n $transform_version && -n $expected ]]; then
    removed=$(step "Consultar duplicatas removidas de $table" \
      sqlite3 -batch -bail -readonly "$work/sqlite/_cnpj_import.sqlite" \
      "SELECT removed FROM _cnpj_transform WHERE version=$transform_version;")
    [[ $removed =~ ^[0-9]+$ ]] || { echo "Auditoria de $table ausente." >&2; exit 1; }
    expected=$((expected - removed))
  fi
  if [[ $rows == 0 || $rows != "$expected" ]]; then
    echo "A contagem de $table diverge do manifesto: $rows de $expected." >&2
    exit 1
  fi
  if [[ $table == estabelecimentos ]]; then
    mv -- "$database" "$original_database"
    database=$original_database
  fi
else
  zip_url="${release_url}${zip}"
  step "Baixar $zip_url" curl -fsSL --retry 3 "$zip_url" -o "$work/$zip"
  echo "Download de $table: $(wc -c < "$work/$zip") bytes"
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
if [[ $table == estabelecimentos ]]; then
  asset="$database.zst"
  step "Compactar $filename com Zstd nível 13" zstd -q -13 -T2 --check -o "$asset" -- "$database"
  packed_bytes=$(stat -c %s "$asset")
  printf '%s contém %s bytes\n' "${asset##*/}" "$packed_bytes"
  half_bytes=$(( (packed_bytes + 1) / 2 ))
  if (( half_bytes > max_asset_bytes )); then
    echo "O SQLite compactado excede o limite para dois anexos." >&2
    exit 1
  fi
  step "Dividir $filename compactado em duas partes" \
    split -b "$half_bytes" --numeric-suffixes=1 -a 1 --additional-suffix=of2 -- "$asset" "$asset.part"
  assets=("$asset.part1of2" "$asset.part2of2")
  rm -- "$asset"
  step "Conferir as duas partes compactadas" bash -o pipefail -c \
    'database=$1; shift; cat -- "$@" | zstd -qdc | cmp - "$database"' verify "$database" "${assets[@]}"
elif [[ $table == simples || -n $zip_prefix ]]; then
  asset="$database.zst"
  step "Compactar $filename com Zstd nível 3" zstd -q -3 -T2 --check -o "$asset" -- "$database"
  step "Conferir a cópia compactada" bash -o pipefail -c 'zstd -qdc -- "$1" | cmp - "$2"' verify "$asset" "$database"
  printf '%s contém %s bytes\n' "${asset##*/}" "$(wc -c < "$asset")"
fi
if [[ $table != estabelecimentos ]]; then assets=("$asset"); fi
if [[ $table == empresas && -f $work/sqlite/cnpj.bitmap ]]; then
  pack_bitmap "$work/sqlite/cnpj.bitmap" "$bitmap_asset"
  assets+=("$bitmap_asset")
fi

step "Revalidar o release antes do envio" check_release
if [[ $table_complete == true ]]; then exit 0; fi
if [[ -n $company_asset ]]; then
  echo "O SQLite de empresas foi publicado durante a importação. Execute novamente para complementar o release." >&2
  exit 1
fi
if [[ $release_exists == true ]]; then
  missing=()
  for asset in "${assets[@]}"; do
    if jq -e --arg name "${asset##*/}" 'any(.[]; .name == $name)' <<< "$release_assets" > /dev/null; then
      step "Conferir ${asset##*/} já anexado" check_asset "$asset"
    else
      missing+=("$asset")
    fi
  done
  for asset in "${missing[@]}"; do
    step "Enviar ${asset##*/} ao release $tag" gh release upload "$tag" -R "$repo" "$asset"
  done
  if [[ -z $monthly_id && $release_title == "$title — Qualificações" ]]; then
    step "Atualizar o título do release $tag" gh release edit "$tag" -R "$repo" --title "$title"
  fi
else
  step "Criar o release $tag e enviar os anexos de $table" gh release create "$tag" -R "$repo" --target "$commit" --latest=false \
    --title "$title" \
    --notes "Tabela $table do CNPJ para $month ($rows linhas). [Dados de origem]($zip_url)" \
    "${assets[@]}"
fi
if [[ -n $monthly_id || $table == estabelecimentos ]]; then
  verify_published_assets "${assets[@]}"
elif [[ -f $bitmap_asset ]]; then
  verify_published_assets "$bitmap_asset"
fi
