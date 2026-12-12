import type { Database } from "bun:sqlite";
import { layouts } from "./cnpj-layout.ts";

const fields = layouts.estabelecimentos.split(" ");
const keys = fields.slice(0, 3).join(", ");
const columns = fields.join(", ");

// The caller owns the transaction. Import order is needed only until the
// duplicate audit is complete. Keep the permanent table in CNPJ order.
export function rebuildEstablishments(db: Database) {
  db.exec(`
    CREATE TABLE _cnpj_estabelecimentos_removed (
      source_rowid INTEGER PRIMARY KEY, kept_rowid INTEGER NOT NULL,
      cnpj_basico INTEGER NOT NULL, cnpj_ordem INTEGER NOT NULL, cnpj_dv INTEGER NOT NULL,
      CHECK (source_rowid > kept_rowid)
    );
    CREATE INDEX IF NOT EXISTS estabelecimentos.idx_estabelecimentos_cnpj
      ON estabelecimentos (${keys});
    WITH duplicates AS MATERIALIZED (
      SELECT ${keys}, min(rowid) AS kept_rowid
      FROM estabelecimentos.estabelecimentos
      GROUP BY ${keys} HAVING count(*) > 1
    )
    INSERT INTO _cnpj_estabelecimentos_removed
    SELECT e.rowid, d.kept_rowid, d.cnpj_basico, d.cnpj_ordem, d.cnpj_dv
    FROM duplicates d CROSS JOIN estabelecimentos.estabelecimentos e USING (${keys})
    WHERE e.rowid <> d.kept_rowid;
  `);
  const equal = fields
    .map((f) => `(a.${f} IS b.${f} AND typeof(a.${f}) = typeof(b.${f}))`)
    .join(" AND ");
  const conflict = db
    .query(
      `
    SELECT r.* FROM _cnpj_estabelecimentos_removed r
    CROSS JOIN estabelecimentos.estabelecimentos a ON a.rowid=r.source_rowid
    CROSS JOIN estabelecimentos.estabelecimentos b ON b.rowid=r.kept_rowid
    WHERE NOT (${equal}) LIMIT 1
  `,
    )
    .get();
  if (conflict)
    throw new Error(
      "Conflicting estabelecimentos for the same CNPJ: " +
        JSON.stringify(conflict),
    );

  const removed = db
    .query<{ n: number }, []>(
      "SELECT count(*) AS n FROM _cnpj_estabelecimentos_removed",
    )
    .get()!.n;
  db.exec(`
    CREATE TABLE estabelecimentos.estabelecimentos_new (
      ${columns}, PRIMARY KEY (${keys})
    ) WITHOUT ROWID;
    INSERT INTO estabelecimentos.estabelecimentos_new
      SELECT ${fields.join(", ")} FROM estabelecimentos.estabelecimentos NOT INDEXED
      ${removed ? "WHERE rowid NOT IN (SELECT source_rowid FROM _cnpj_estabelecimentos_removed)" : ""}
      ORDER BY ${keys};
    DROP TABLE estabelecimentos.estabelecimentos;
    ALTER TABLE estabelecimentos.estabelecimentos_new RENAME TO estabelecimentos;
  `);
  db.query(
    "INSERT INTO _cnpj_transform(version,policy,removed) VALUES (5,?,?)",
  ).run(
    "estabelecimentos: remove exact copies, keep earliest source rowid, reject conflicting CNPJs",
    removed,
  );
  return removed;
}
