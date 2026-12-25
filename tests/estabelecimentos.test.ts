import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { transformSnapshot } from "../lib/import/transform.ts";
import { layouts } from "../lib/core/layout.ts";

const schema = await Bun.file(
  new URL("../lib/import/schema.sql", import.meta.url),
).text();
function fixture() {
  const db = new Database(":memory:");
  for (const table of Object.keys(layouts))
    db.exec(`ATTACH ':memory:' AS ${table}`);
  db.exec(schema);
  db.exec(`INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia)
    VALUES (1,1,9,'A'),(1,2,6,'B'),(1,1,9,'A'),(1,1,9,'A')`);
  return db;
}

test("estabelecimentos keeps one exact copy per CNPJ and audits every removal", () => {
  using db = fixture();
  expect(transformSnapshot(db).establishmentsRemoved).toBe(2);
  expect(transformSnapshot(db).establishmentsRemoved).toBe(2);
  expect(
    db
      .query(
        "SELECT * FROM _cnpj_estabelecimentos_removed ORDER BY source_rowid",
      )
      .values(),
  ).toEqual([
    [3, 1, 1, 1, 9],
    [4, 1, 1, 1, 9],
  ]);
  expect(db.query("SELECT count(*) FROM estabelecimentos").values()).toEqual([
    [2],
  ]);
  expect(() => db.query("SELECT rowid FROM estabelecimentos").get()).toThrow();
  expect(() =>
    db.run(
      "INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv) VALUES (1,1,9)",
    ),
  ).toThrow();
});

test("conflicting payload aborts the rebuild without losing any source rows", () => {
  using db = fixture();
  db.run("UPDATE estabelecimentos SET complemento='' WHERE rowid=4");
  expect(() => transformSnapshot(db)).toThrow("Conflicting estabelecimentos");
  expect(
    db.query("SELECT count(rowid) FROM estabelecimentos").values(),
  ).toEqual([[4]]);
  expect(db.query("SELECT version FROM _cnpj_transform").values()).toEqual([
    [4],
  ]);
  db.run("UPDATE estabelecimentos SET complemento=NULL WHERE rowid=4");
  expect(transformSnapshot(db).establishmentsRemoved).toBe(2);
});

test("CNPJ ordered reads use the primary table without a temporary sort", () => {
  using db = fixture();
  db.run(
    "INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv) VALUES ('AB123456',1,0),(0,'E08G',12)",
  );
  transformSnapshot(db);
  const plan = db
    .query(
      "EXPLAIN QUERY PLAN SELECT * FROM estabelecimentos ORDER BY cnpj_basico,cnpj_ordem,cnpj_dv",
    )
    .all();
  expect(JSON.stringify(plan)).not.toContain("TEMP B-TREE");
  expect(
    db.query("PRAGMA estabelecimentos.index_list(estabelecimentos)").all(),
  ).toMatchObject([{ origin: "pk", unique: 1 }]);
  expect(
    db
      .query(
        "SELECT cnpj_basico FROM estabelecimentos WHERE cnpj_basico='AB123456' OR cnpj_ordem='E08G'",
      )
      .values(),
  ).toEqual([]);
  db.clearQueryCache();
  db.exec(schema);
  expect(transformSnapshot(db).establishmentsRemoved).toBe(2);
});
