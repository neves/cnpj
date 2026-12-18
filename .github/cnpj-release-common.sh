#!/usr/bin/env bash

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

free_runner_space() {
  sudo -n rm -rf -- /usr/local/lib/android /usr/share/dotnet /usr/share/swift \
    /opt/ghc /usr/local/.ghcup /opt/hostedtoolcache
}

resolve_source() {
  local month=$1 mirror release
  mirror=${CNPJ_MIRROR_URL:-https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos}
  mirror=${mirror%/}
  step "Baixar a listagem do espelho" curl -fsSL --retry 3 "$mirror/" > "$2" || return
  release=$(step "Localizar a publicação de $month" python3 - "$month" "$2" <<'PY'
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
  ) || return
  printf '%s/%s\n' "$mirror" "$release"
}

monthly_notes() {
  printf 'Dados abertos do CNPJ em SQLite.\n\n[Origem dos ZIPs](%s)\n\n<!-- cnpj-monthly-source:%s -->\n' "$1" "$1"
}

table_assets() {
  case "$1" in
    estabelecimentos) printf '%s\n' estabelecimentos.sqlite.zst.part1of2 estabelecimentos.sqlite.zst.part2of2 ;;
    empresas|simples|socios) printf '%s.sqlite.zst\n' "$1" ;;
    *) printf '%s.sqlite\n' "$1" ;;
  esac
}

require_assets() {
  local assets=$1 missing
  shift
  missing=$(jq -r --args '
    ($ARGS.positional - [.[] | select(.state == "uploaded" and .size > 0 and
      (.digest // "" | test("^sha256:[0-9a-f]{64}$"))) | .name])[]' "$@" <<< "$assets") || return
  if [[ -n $missing ]]; then
    printf 'Anexos ausentes ou sem SHA-256 válido:\n%s\n' "$missing" >&2
    return 1
  fi
}

release_asset_matches() {
  local assets=$1 name=$2 size=$3 digest=$4
  jq -e --arg name "$name" --arg digest "$digest" --argjson size "$size" \
    'any(.[]; .name == $name and .state == "uploaded" and .size == $size and .digest == $digest)' \
    <<< "$assets" > /dev/null
}
