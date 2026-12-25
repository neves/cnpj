"""Prepare deterministic, complete root windows from a local monthly release. Private output."""

import collections
import os
import random
import sqlite3
import sys
from pathlib import Path

import orjson as js

DATA = Path(os.environ["DATA"])
TABLES = ["estabelecimentos", "empresas", "simples", "socios"]
DOMAINS = ["cnaes", "municipios", "motivos", "paises", "naturezas", "qualificacoes"]
WIDTH = 2048
# These are source keys. Keep the stored precision (e.g. capital in whole reais).
sizes = {
    "natureza_juridica": 4,
    "qualificacao_responsavel": 2,
    "data_situacao_cadastral": 8,
    "data_inicio_atividade": 8,
    "data_situacao_especial": 8,
    "motivo_situacao_cadastral": 2,
    "pais": 3,
    "cnae_fiscal_principal": 7,
    "cnae_fiscal_secundaria": 7,
    "municipio": 4,
    "data_opcao_simples": 8,
    "data_exclusao_simples": 8,
    "data_opcao_mei": 8,
    "data_exclusao_mei": 8,
    "qualificacao_socio": 2,
    "data_entrada_sociedade": 8,
    "qualificacao_representante_legal": 2,
}


def connect(name):
    return sqlite3.connect(
        (DATA / (name + ".sqlite")).as_uri() + "?mode=ro&immutable=1", uri=True
    )


def normal(k, v):
    if type(v) != int:
        return v
    if k == "tipo_logradouro":
        return streets[v]
    if k in ("opcao_mei", "opcao_simples"):
        return "NS"[v]
    if k in ("cnpj_cpf_socio", "representante_legal"):
        if v >= 10**14:
            return str(v - 10**14).zfill(14)
        if v >= 10**12:
            return str(v - 10**12).zfill(11)
        return "***" + str(v).zfill(6) + "**"
    return str(v).zfill(sizes.get(k, 0))


def describe(e, c, q):
    lookups = {}

    def lookup(t, k):
        if k is not None and k != "":
            value = catalog[t].get(int(k) if str(k).isdigit() else k)
            lookups.setdefault(t, {})[str(k)] = value

    for t, k in [
        ("municipios", "municipio"),
        ("paises", "pais"),
        ("motivos", "motivo_situacao_cadastral"),
        ("cnaes", "cnae_fiscal_principal"),
    ]:
        lookup(t, e[k])
    for k in (e["cnae_fiscal_secundaria"] or "").split(","):
        lookup("cnaes", k)
    if c:
        lookup("naturezas", c["natureza_juridica"])
        lookup("qualificacoes", c["qualificacao_responsavel"])
    for row in q:
        lookup("paises", row["pais"])
        for k in ["qualificacao_socio", "qualificacao_representante_legal"]:
            lookup("qualificacoes", row[k])
    return lookups


def window(first, last):
    rows = {}
    for t in TABLES:
        rows[t] = collections.defaultdict(list)
        for row in db[t].execute(
            f"SELECT * FROM {t} WHERE cnpj_basico BETWEEN ? AND ? " +
            ("AND cnpj_ordem NOT GLOB '*[^0-9]*' " if t == "estabelecimentos" else "") +
            "ORDER BY cnpj_basico",
            (first, last),
        ):
            rows[t][row[0]].append(row)

    def values(t, row):
        return [
            normal(k, v) for k, v in zip(schema[t], row[3 if t == TABLES[0] else 1 :])
        ]

    def one(t):
        match = rows[t].get(root)
        if match:
            assert len(match) == 1
            return values(t, match[0])

    for root, units in rows["estabelecimentos"].items():
        c = one("empresas")
        s = one("simples")
        q = [values("socios", x) for x in rows["socios"][root]]
        company = dict(zip(schema["empresas"], c or []))
        partners = [dict(zip(schema["socios"], x)) for x in q]
        for row in units:
            key = str(root).zfill(8) + str(row[1]).zfill(4) + str(row[2]).zfill(2)
            assert len(key) == 14
            e = values("estabelecimentos", row)
            yield [
                key,
                e,
                c,
                s,
                q,
                describe(dict(zip(schema["estabelecimentos"], e)), company, partners),
            ]


if __name__ == "__main__":
    streets = js.loads(Path("streets.json").read_bytes())
    catalog = {
        t: dict(connect(t).execute("SELECT codigo,descricao FROM " + t))
        for t in DOMAINS
    }
    db = {t: connect(t) for t in TABLES}
    schema = {
        t: [c[1] for c in db[t].execute("pragma table_info(" + t + ")")][
            3 if t == TABLES[0] else 1 :
        ]
        for t in TABLES
    }
    Path("schema.json").write_bytes(js.dumps(schema))
    seed = random.Random(202612)
    # One cluster per stratum. The last 256 possible roots are outside this frame.
    N = 128
    count = 100_000_000 // WIDTH
    windows = [
        seed.randrange(i * count // N, (i + 1) * count // N) * WIDTH for i in range(N)
    ]
    Path("windows.json").write_bytes(js.dumps(windows))
    if len(sys.argv) > 1:
        windows = list(map(int, sys.argv[1:]))
    with open("stress.ndjson" if len(sys.argv) > 1 else "records.ndjson", "wb") as out:
        for i, first in enumerate(windows):
            out.writelines(
                js.dumps(row) + b"\n"
                for row in window(
                    first, first if len(sys.argv) > 1 else first + WIDTH - 1
                )
            )
            if i % 16 == 15:
                print(i + 1, out.tell(), flush=True)
