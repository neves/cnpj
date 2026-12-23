#!/usr/bin/env bash
# Download one immutable snapshot; never replace a live database.
set -euo pipefail
month=${1:?use YYYY-MM}
root=${2:-/srv/cnpj}
[[ $month =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]] || exit 2
mkdir -p "$root"
[[ ! -e "$root/$month" ]] || { echo "Destino já existe" >&2; exit 1; }
stage=$(mktemp -d "$root/.download-$month-XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/db"
if [[ -n ${LOCAL_RELEASE:-} ]]; then
  cp "$LOCAL_RELEASE/release.json" "$stage/release.json"
else
  curl -fsSL --retry 3 "https://api.github.com/repos/neves/cnpj/releases/tags/cnpj-$month" -o "$stage/release.json"
fi
jq -e --arg tag "cnpj-$month" '.tag_name==$tag' "$stage/release.json" >/dev/null
fetch() {
  local name=$1 digest
  digest=$(jq -er --arg name "$name" '.assets[]|select(.name==$name)|.digest' "$stage/release.json")
  [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
  if [[ -n ${LOCAL_RELEASE:-} ]]; then
    ln -s "$(realpath "$LOCAL_RELEASE/$name")" "$stage/$name"
  else
    curl -fsSL --retry 3 "https://github.com/neves/cnpj/releases/download/cnpj-$month/$name" -o "$stage/$name"
  fi
  (cd "$stage"; printf '%s  %s\n' "${digest#sha256:}" "$name" | sha256sum --check -)
}
for name in cnaes municipios motivos naturezas paises qualificacoes; do
  fetch "$name.sqlite"
  cp "$stage/$name.sqlite" "$stage/db/"
done
for name in empresas simples socios estabelecimentos; do
  if [[ $name == estabelecimentos ]]; then
    fetch estabelecimentos.sqlite.zst.part1of2
    fetch estabelecimentos.sqlite.zst.part2of2
    cat "$stage"/estabelecimentos.sqlite.zst.part{1,2}of2 | zstd -dq -o "$stage/db/$name.sqlite"
  else
    fetch "$name.sqlite.zst"
    zstd -dq -c < "$stage/$name.sqlite.zst" > "$stage/db/$name.sqlite"
  fi
done
for file in "$stage"/db/*.sqlite; do
  table=$(basename "$file" .sqlite)
  [[ $(sqlite3 -readonly "$file" "SELECT 1 FROM $table LIMIT 1") == 1 ]]
done
chmod 755 "$stage/db"
chmod 444 "$stage"/db/*.sqlite
mv -T "$stage/db" "$root/$month"
