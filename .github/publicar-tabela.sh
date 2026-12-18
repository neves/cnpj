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
  qualificacoes) zip=Qualificacoes.zip ;;
  motivos) zip=Motivos.zip ;;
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
zip_url="${mirror}/${release}${zip}"
curl -fsSL --retry 3 "$zip_url" -o "$work/zips/$zip"
unzip -tqq "$work/zips/$zip"
CNPJ_LOG=0 CNPJ_NATIVE_IMPORT=1 CNPJ_NATIVE_HASH=0 \
  bash "$root/mise-tasks/base/importar" "$work/zips" "$work/sqlite"

database="$work/sqlite/$filename"
[[ $(sqlite3 -readonly "$database" 'PRAGMA quick_check;') == ok ]]
rows=$(sqlite3 -readonly "$database" "SELECT count(*) FROM $table;")
if [[ $rows == 0 ]]; then
  echo "A tabela $table está vazia." >&2
  exit 1
fi

check_release
if [[ $release_exists == true ]]; then
  gh release upload "$tag" -R "$repo" "$database"
  if [[ $release_title == "$title — Qualificações" ]]; then
    gh release edit "$tag" -R "$repo" --title "$title"
  fi
else
  gh release create "$tag" -R "$repo" --target "$commit" --latest=false \
    --title "$title" \
    --notes "Tabela $table do CNPJ para $month ($rows linhas). [ZIP de origem]($zip_url)" \
    "$database"
fi
