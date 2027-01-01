"""Compara todas as colunas com o Rust, inclusive se a ordem física mudou."""
import sys

import duckdb

db = duckdb.connect(config={"threads": 2, "memory_limit": "3200MB"})
db.read_parquet("Estabelecimentos7.parquet").create_view("ref")
cols = db.table("ref").columns
assert len(cols) == 30
keys = "cnpj_basico,cnpj_ordem,cnpj_dv"
for i, path in enumerate(sys.argv[1:]):
    name = f"t{i}"
    db.read_parquet(path).create_view(name)
    assert db.table(name).columns == cols
    source = name if "sorted" in path else f"(select * from {name} order by {keys})"
    checks = ",".join(f'count(*) filter (where ref."{c}" is distinct from b."{c}")' for c in cols)
    count, *diff = db.execute(
        f"select count(*), {checks} from ref positional join {source} b"
    ).fetchall()[0]
    print(path, count, {k:v for k,v in zip(cols,diff) if v},flush=True)
    assert count == 4753435 and not any(diff)
