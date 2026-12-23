"""Atualiza o mapa local a partir do CSV Municípios Brasileiros e da API do IBGE."""
import csv
import json
import sys
from pathlib import Path

with open(sys.argv[1], encoding="utf8") as source:
    rows = list(csv.DictReader(source))
with open(sys.argv[2], encoding="utf8") as source:
    cities = {str(city["id"]): city for city in json.load(source)}

mapping = {}
for row in rows:
    code = row["siafi_id"].zfill(4)
    ibge = row["codigo_ibge"]
    city = cities.pop(ibge)
    state = city["regiao-imediata"]["regiao-intermediaria"]["UF"]
    if code in mapping or str(state["id"]) != row["codigo_uf"]:
        raise ValueError(row)
    mapping[code] = dict(nome=city["nome"], uf=state["sigla"], ibge=ibge)
if cities:
    raise ValueError(f"Sem correspondência: {list(cities)}")

Path(__file__).with_name("mapa.json").write_text(
    json.dumps(mapping, ensure_ascii=False, sort_keys=True, indent=2) + "\n",
    encoding="utf8",
)
