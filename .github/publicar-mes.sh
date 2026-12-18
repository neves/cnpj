#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

source "$(dirname "$0")/cnpj-release-common.sh"
month=${MES:?Competência obrigatória}
repo=${GITHUB_REPOSITORY:?Repositório GitHub obrigatório}
if [[ ! $month =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]]; then
  echo "Competência inválida. Use YYYY-MM." >&2
  exit 1
fi
tag="cnpj-$month"

release_json() {
  gh release view "$tag" -R "$repo" --json databaseId,isDraft,body,assets,url
}

case "${1:-}" in
  preparar)
    if ! release=$(release_json 2>&1); then
      if [[ $release != 'release not found' ]]; then
        printf '%s\n' "$release" >&2
        exit 1
      fi
      listing=$(mktemp)
      trap 'rm -f -- "$listing"' EXIT
      origin=$(resolve_source "$month" "$listing")
      step "Criar rascunho $tag" gh release create "$tag" -R "$repo" \
        --draft --target "$GITHUB_SHA" --title "CNPJ — $month" --latest=false \
        --notes "$(monthly_notes "$origin")"
      release=$(release_json)
    fi
    body=$(jq -r .body <<< "$release")
    origin=$(sed -n 's/^<!-- cnpj-monthly-source:\(.*\) -->$/\1/p' <<< "$body")
    if [[ ! $origin =~ ^https?://[^[:space:]\<\>]+/$month-[0-9]{2}/$ ||
      $body != "$(monthly_notes "$origin")" ]]; then
      echo "O release $tag não pertence ao workflow mensal." >&2
      exit 1
    fi
    id=$(jq -er '.databaseId | numbers' <<< "$release")
    printf 'origem=%s\nrelease_id=%s\n' "$origin" "$id" >> "$GITHUB_OUTPUT"
    ;;
  finalizar)
    release=$(release_json)
    if [[ $(jq -r .databaseId <<< "$release") != "${CNPJ_MONTHLY_RELEASE_ID:?}" ||
      $(jq -r .body <<< "$release") != "$(monthly_notes "${CNPJ_MONTHLY_SOURCE:?}")" ]]; then
      echo "O release $tag diverge da preparação mensal." >&2
      exit 1
    fi
    assets=$(jq -c .assets <<< "$release")
    mapfile -t required < <(
      for table in cnaes empresas estabelecimentos motivos municipios naturezas paises qualificacoes simples socios; do
        table_assets "$table"
      done
    )
    if jq -e 'any(.[]; .name == "cnpj.bitmap.zst")' <<< "$assets" > /dev/null; then
      required+=(cnpj.bitmap.zst)
    fi
    step "Conferir os anexos do mês" require_assets "$assets" "${required[@]}"
    if jq -e .isDraft <<< "$release" > /dev/null; then
      step "Publicar release $tag" gh release edit "$tag" -R "$repo" --draft=false --latest=false
      release=$(release_json)
    fi
    jq -e '.isDraft == false' <<< "$release" > /dev/null
    jq -r .url <<< "$release"
    ;;
  *) echo "Uso: $0 preparar|finalizar" >&2; exit 1 ;;
esac
