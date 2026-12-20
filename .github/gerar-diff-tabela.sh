#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

source "$(dirname "$0")/cnpj-release-common.sh"
month=${1:?Competência obrigatória}
table=${2:?Tabela obrigatória}
repo=${GITHUB_REPOSITORY:?Repositório obrigatório}
if [[ ! $month =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ || $month == 0000-01 ]]; then
  echo "Competência inválida. Use YYYY-MM." >&2
  exit 1
fi
case "$table" in
  cnaes|empresas|estabelecimentos|motivos|municipios|naturezas|paises|qualificacoes|simples|socios) ;;
  *) echo "Tabela inválida: $table" >&2; exit 1 ;;
esac

previous=$(date -u -d "$month-01 -1 month" +%Y-%m)
name="diff-$table-$previous--$month.sqlite"
tag="cnpj-$month"

if [[ ${3:-} == --check-existing ]]; then
  release=$(step "Consultar release de destino $tag" gh release view "$tag" -R "$repo" --json isDraft,assets)
  if ! jq -e '.isDraft == false' <<< "$release" > /dev/null; then
    echo "O release $tag ainda está em rascunho." >&2
    exit 1
  fi
  exists=$(jq -r --arg name "$name" '
    any(.assets[]; .name == $name and .state == "uploaded" and .size > 0)
  ' <<< "$release")
  if [[ $exists == true ]]; then
    echo "O diff $name já está no release $tag."
  fi
  printf 'exists=%s\n' "$exists" >> "${GITHUB_OUTPUT:?Arquivo de saídas obrigatório}"
  exit 0
fi

if [[ $table == estabelecimentos && ( $month == 2024-12 || $previous == 2024-12 ) ]]; then
  echo "A partição 3 de estabelecimentos está ausente em 2024-12. As competências têm coberturas diferentes." >&2
  exit 1
fi
work=$(mktemp -d "${RUNNER_TEMP:-/tmp}/cnpj-diff.XXXXXXXX")
filename="$table.sqlite"
trap 'rm -rf -- "$work"' EXIT

fetch_snapshot() {
  local period=$1 dir="$work/$1" tag="cnpj-$1" release selected name
  local -a assets=() patterns=()
  mkdir "$dir"
  release=$(step "Consultar release $tag" gh release view "$tag" -R "$repo" --json isDraft,assets)
  if ! jq -e '.isDraft == false' <<< "$release" > /dev/null; then
    echo "O release $tag ainda está em rascunho." >&2
    return 1
  fi
  selected=$(jq -ce --arg file "$filename" '
    .assets | if any(.[]; .name == $file) then
      [.[] | select(.name == $file)]
    elif any(.[]; .name == ($file + ".zst")) then
      [.[] | select(.name == ($file + ".zst"))]
    else
      [.[] | select(.name | startswith($file + ".zst.part")) |
        . + (.name | ltrimstr($file + ".zst.part") |
          capture("^(?<part>[1-9][0-9]*)of(?<total>[1-9][0-9]*)$") |
          map_values(tonumber))] |
      sort_by(.part) |
      select(length > 0 and map(.part) == [range(1; length + 1)] and
        ([.[].total] | unique) == [length])
    end' <<< "$release") || {
    echo "Anexos ausentes ou incompletos para $filename no release $tag." >&2
    return 1
  }
  mapfile -t assets < <(jq -r '.[].name' <<< "$selected")
  require_assets "$selected" "${assets[@]}"
  for name in "${assets[@]}"; do patterns+=(--pattern "$name"); done
  step "Baixar $filename de $period" gh release download "$tag" -R "$repo" --dir "$dir" "${patterns[@]}"
  jq -r '.[] | "\(.digest | ltrimstr("sha256:"))  \(.name)"' <<< "$selected" |
    (cd "$dir" && sha256sum --check)
  if [[ ${assets[0]} != "$filename" ]]; then
    step "Extrair $filename de $period" bash -o pipefail -c \
      'cd "$1" || exit; output=$2; shift 2; cat -- "$@" | zstd -qd -o "$output"' \
      extract "$dir" "$filename" "${assets[@]}"
    (cd "$dir" && rm -- "${assets[@]}")
  fi
}

if [[ $table == estabelecimentos && ${CNPJ_FREE_RUNNER_SPACE:-0} == 1 ]]; then
  step "Liberar espaço para o diff de estabelecimentos" free_runner_space
  df -h "$work"
fi
fetch_snapshot "$previous"
fetch_snapshot "$month"
output="$work/$name"
step "Gerar diff de $table" env CNPJ_LOG=console bun "$(dirname "$0")/comparar-tabela.ts" \
  "$month" "$table" "$work/$previous/$filename" "$work/$month/$filename" "$output"

size=$(stat -c %s "$output")
if (( size >= 2 * 1024 * 1024 * 1024 )); then
  echo "O diff tem $size bytes. O GitHub exige anexos menores que 2 GiB." >&2
  exit 1
fi
hash=$(sha256sum -- "$output")
digest="sha256:${hash%% *}"
release=$(step "Consultar release de destino $tag" gh release view "$tag" -R "$repo" --json isDraft,assets,url)
if ! jq -e '.isDraft == false' <<< "$release" > /dev/null; then
  echo "O release $tag ainda está em rascunho." >&2
  exit 1
fi
assets=$(jq -c .assets <<< "$release")
if jq -e --arg name "$name" 'any(.[]; .name == $name)' <<< "$assets" > /dev/null; then
  if ! release_asset_matches "$assets" "$name" "$size" "$digest"; then
    echo "O release $tag já contém um $name com conteúdo diferente." >&2
    exit 1
  fi
  echo "O diff já está no release $tag com o mesmo SHA-256."
else
  step "Enviar $name ao release $tag" gh release upload "$tag" -R "$repo" "$output"
  assets=$(step "Consultar anexos de $tag" gh release view "$tag" -R "$repo" --json assets --jq '.assets')
  step "Conferir SHA-256 de $name no GitHub" release_asset_matches "$assets" "$name" "$size" "$digest"
fi
jq -r .url <<< "$release"
