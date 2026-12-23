#!/usr/bin/env python3
"""Recompose stocks backward from December 2026 and aggregate paired comparisons."""

import csv
import itertools
import sqlite3
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

history, snap, work, dest = map(Path, sys.argv[1:5])
dest.mkdir(parents=True, exist_ok=True)
months = [f"{i // 12:04d}-{i % 12 + 1:02d}" for i in range(2023 * 12 + 4, 2027 * 12)]
big = ["empresas", "estabelecimentos", "simples", "socios"]
small = ["cnaes", "motivos", "municipios", "naturezas", "paises", "qualificacoes"]
counts = iter((work / "counts.txt").read_text().splitlines())
sizes = {k: int(next(counts)) for k in counts}
series = []
totals = []
flows = []
denoms = {}


def db(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def diff(table):
    conn = db(snap / f"diff-{table}-2026-11--2026-12.sqlite")
    assert conn.execute("select * from competencias").fetchall() == [tuple(months[-2:])]
    return conn


def store(name, rows):
    with open(dest / (name + ".csv"), "w", encoding="utf-8", newline="") as f:
        out = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        out.writeheader()
        out.writerows(rows)


def percent(n, d):
    return round(n * 100 / d, 8) if d else None


def load(table):
    rows = defaultdict(dict)
    with (work / (table + ".csv")).open() as f:
        for r in csv.DictReader(f):
            assert r.pop("table") == table
            field, m = r.pop("field"), r.pop("month")
            assert m not in rows[field]
            rows[field][m] = Counter({k: int(v) for k, v in r.items()})
    return rows


def history_meta(table):
    conn = db(history / f"{table}_historico.sqlite")
    meta = {}
    for prev, m, cov, d, a, p in conn.execute(
        "SELECT anterior,atual,cobertura,exclusoes,inclusoes,alteracoes FROM competencias"
    ):
        assert prev == months[months.index(m) - 1]
        meta[m] = (d, a, p, cov == "completa")
    q = diff(table)
    last = Counter({op: n for _, op, n in q.execute("select * from resumo")})
    meta[months[-1]] = (last["exclusao"], last["inclusao"], last["alteracao"], True)
    assert sorted(meta) == months[1:]
    return meta


def prepare(table):
    is_domain = table in small
    is_partner = table == "socios"
    if is_domain:
        hist = db(history / "historico.sqlite")
        assert (
            hist.execute(
                "select anterior,atual from competencias where tabela=? order by atual",
                (table,),
            ).fetchall()
            == list(itertools.pairwise(months))[:-1]
        )
        end = (
            db(snap / f"{table}.sqlite")
            .execute(f"SELECT count(*) FROM {table}")
            .fetchone()[0]
        )
        rows = {"descricao": {m: Counter() for m in months[1:]}}
        vals = rows["descricao"]
        vals["final"] = Counter(delta=end, inserted=end)
        events = list(
            hist.execute(
                f"SELECT mes,codigo,evento FROM {table}_historico ORDER BY mes,codigo,mudanca_id,evento"
            )
        )
        events.extend(
            (months[-1], k, e)
            for k, e in diff(table).execute(f"SELECT codigo,evento FROM {table}")
        )
        seen = set()
        for m, k, e in events:
            r = vals[m]
            if e == 0:
                r["removed"] += 1
            if e == 1:
                r["inserted"] += 1
            if e == 2:
                r["paired"] += 1
                r["replaced"] += 1
                r["first"] += int(k not in seen)
                seen.add(k)
        meta = {
            m: (vals[m]["removed"], vals[m]["inserted"], vals[m]["paired"], True)
            for m in months[1:]
        }
    else:
        rows = load(table)
        meta = history_meta(table)
        end = sizes[table]
        if not is_partner:
            assert rows["qualquer_campo"]["final"]["inserted"] == end

    main = rows["descricao" if is_domain else "qualquer_campo"]
    active = main["final"]["active_delta"] if table == "estabelecimentos" else 0
    stock = end
    roots = None
    for m in reversed(months[1:]):
        d, a, p, complete = meta[m]
        r = main[m]
        assert (r["removed"], r["inserted"]) == (d, a), (table, m)
        assert r["paired"] == p if not is_partner else p == 0, (table, m, r, p)
        assert r["replaced"] + r["filled"] + r["cleared"] + r["equal"] == r["paired"]
        prev = stock + d - a
        active -= r["active_delta"]
        both = active - r["active_lost"]
        if table == "estabelecimentos":
            assert 0 <= both <= active <= prev
        if is_partner:
            if roots is not None:
                assert roots == r["partner_pairs"] + r["partner_in"]
            roots = r["partner_pairs"] + r["partner_out"]
            assert roots <= prev and r["partner_pairs"] + r["partner_in"] <= stock
        denoms[table, m] = (
            r["partner_pairs"] if is_partner else prev - d,
            both,
            complete,
        )
        flows.append(
            {
                "tabela": table,
                "mes": m,
                "cobertura": "completa" if complete else "parcial",
                "inicio": prev,
                "inclusoes": a,
                "exclusoes": d,
                "final": stock,
                "pares": p if not is_partner else None,
                "sem_diferenca_normalizada": r["equal"] if not is_partner else None,
                "raizes_com_socios_nos_dois": r["partner_pairs"]
                if is_partner
                else None,
                "raizes_com_movimento_nos_dois": r["paired"] if is_partner else None,
                "raizes_incluidas": r["partner_in"] if is_partner else None,
                "raizes_excluidas": r["partner_out"] if is_partner else None,
            }
        )
        stock = prev
    for field, by_month in rows.items():
        end_present = by_month["final"]["delta"] if not is_partner else None
        present = end_present
        records = []
        for m in reversed(months[1:]):
            eligible, both, complete = denoms[table, m]
            r = by_month[m]
            actual = r["filled"] + r["cleared"] + r["replaced"]
            if not is_domain and not is_partner:
                present -= r["delta"]
                prior = present - r["removed_filled"]
                assert (
                    0 <= prior <= eligible
                    and r["cleared"] + r["replaced"] <= prior
                    and r["filled"] <= eligible - prior
                ), (table, m, field, prior, eligible, r)
            else:
                prior = None
            if table != "estabelecimentos":
                both = None
            assert not both or r["active_changed"] <= both
            assert 0 <= actual <= eligible
            records.append(
                {
                    "tabela": table,
                    "campo": field,
                    "mes": m,
                    "cobertura": "completa" if complete else "parcial",
                    "comparaveis": eligible,
                    "alteracoes": actual,
                    "taxa_pct": percent(actual, eligible),
                    "preenchimentos": r["filled"] if prior is not None else None,
                    "remocoes": r["cleared"] if prior is not None else None,
                    "substituicoes": r["replaced"] if prior is not None else None,
                    "preenchidos_antes": prior,
                    "ativos_nos_dois": both,
                    "alteracoes_ativos": r["active_changed"]
                    if both is not None
                    else None,
                    "taxa_ativos_pct": percent(r["active_changed"], both),
                }
            )
        series.extend(reversed(records))
        valid = [r for r in reversed(records) if r["cobertura"] == "completa"]
        n = len(valid)

        def total(k, valid=valid):
            return sum(r[k] for r in valid) if valid[0][k] is not None else None

        def rate(sample):
            return percent(
                sum(r["alteracoes"] for r in sample),
                sum(r["comparaveis"] for r in sample),
            )

        changes = total("alteracoes")
        prior = total("preenchidos_antes")
        peak = max(valid, key=lambda x: x["alteracoes"])
        typical = statistics.median([r["taxa_pct"] for r in valid])
        recent = valid[-12:]
        assert len(recent) == 12 and recent[0]["mes"] == "2026-01"

        def recent_rate(num, den, recent=recent):
            if recent[0][den] is not None:
                return percent(sum(r[num] for r in recent), sum(r[den] for r in recent))

        totals.append(
            {
                "tabela": table,
                "campo": field,
                "transicoes": n,
                "comparaveis": total("comparaveis"),
                "alteracoes": changes,
                "chaves_distintas": sum(by_month[r["mes"]]["first"] for r in valid),
                "media_mensal": round(changes / n, 2),
                "mediana_mensal": statistics.median([r["alteracoes"] for r in valid]),
                "taxa_mensal_pct": rate(valid),
                "mediana_taxas_pct": typical,
                "taxa_2026_pct": rate(recent),
                "alteracoes_2026": sum(r["alteracoes"] for r in recent),
                "taxa_ativos_2026_pct": recent_rate(
                    "alteracoes_ativos", "ativos_nos_dois"
                ),
                "taxa_sobre_preenchidos_2026_pct": percent(
                    sum(r["remocoes"] + r["substituicoes"] for r in recent),
                    sum(r["preenchidos_antes"] for r in recent),
                )
                if prior is not None
                else None,
                "preenchimentos": total("preenchimentos"),
                "remocoes": total("remocoes"),
                "substituicoes": total("substituicoes"),
                "preenchidos_antes": prior,
                "taxa_sobre_preenchidos_pct": percent(
                    changes - total("preenchimentos"), prior
                )
                if prior
                else None,
                "cobertura_final_pct": percent(end_present, end)
                if prior is not None
                else None,
                "ativos_nos_dois": total("ativos_nos_dois"),
                "alteracoes_ativos": total("alteracoes_ativos"),
                "taxa_ativos_pct": percent(
                    total("alteracoes_ativos"), total("ativos_nos_dois")
                ),
                "pico_mes": peak["mes"] if changes else None,
                "pico_alteracoes": peak["alteracoes"],
            }
        )
        assert totals[-1]["chaves_distintas"] <= changes
    print(table, len(rows), stock, end, flush=True)


for t in sys.argv[5:] or big + small:
    prepare(t)
store("campos", totals)
store("mensal", series)
store("movimentos", sorted(flows, key=lambda r: (r["tabela"], r["mes"])))
