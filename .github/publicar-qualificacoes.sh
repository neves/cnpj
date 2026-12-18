#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

month=${1:-}
repo=${2:?Repositório GitHub obrigatório}
commit=${3:?Commit obrigatório}
if [[ ! $month =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]]; then
  echo "Competência inválida. Use YYYY-MM." >&2
  exit 1
fi

tag="cnpj-$month"
check_release() {
  local result
  if ! result=$(gh release view "$tag" -R "$repo" --json url,isDraft,assets 2>&1); then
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
  if jq -e 'any(.assets[]; .name == "qualificacoes.sqlite" or
    .name == "qualificacoes.sqlite.zst" or (.name | startswith("qualificacoes.sqlite.zst.part")))' \
    <<< "$result" > /dev/null; then
    echo "A tabela de qualificações já está anexada ao release $tag." >&2
    exit 1
  fi
  release_exists=true
}

check_release
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/zips"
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
zip_url="${mirror}/${release}Qualificacoes.zip"
curl -fsSL --retry 3 "$zip_url" -o "$work/zips/Qualificacoes.zip"
unzip -tqq "$work/zips/Qualificacoes.zip"
CNPJ_LOG=0 CNPJ_NATIVE_IMPORT=0 CNPJ_NATIVE_HASH=0 \
  bash "$root/mise-tasks/base/importar" "$work/zips" "$work/sqlite"

database="$work/sqlite/qualificacoes.sqlite"
[[ $(sqlite3 -readonly "$database" 'PRAGMA quick_check;') == ok ]]
rows=$(sqlite3 -readonly "$database" 'SELECT count(*) FROM qualificacoes;')
if [[ $rows == 0 ]]; then
  echo "A tabela qualificacoes está vazia." >&2
  exit 1
fi

check_release
if [[ $release_exists == true ]]; then
  gh release upload "$tag" -R "$repo" "$database"
else
  gh release create "$tag" -R "$repo" --target "$commit" --latest=false \
    --title "CNPJ — $month — Qualificações" \
    --notes "Tabela de qualificações do CNPJ para $month ($rows linhas). [ZIP de origem]($zip_url)" \
    "$database"
fi
