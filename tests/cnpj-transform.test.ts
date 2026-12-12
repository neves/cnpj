import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { layouts } from "../lib/cnpj-layout.ts";
import { openSnapshot } from "../lib/cnpj-snapshot.ts";
import { transformSnapshot } from "../lib/cnpj-transform.ts";

test("transforma chaves e mantém a versão mais completa de cada empresa", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cnpj-transform-"));
  try {
    using db = await openSnapshot(directory, Object.keys(layouts), true);
    db.exec(
      "CREATE TABLE _cnpj_import (archive TEXT, id INTEGER, done INTEGER)",
    );
    db.exec("INSERT INTO _cnpj_import VALUES ('empresas.zip',0,1)");
    for (const [table, layout] of Object.entries(layouts))
      db.exec(
        `CREATE TABLE ${table}.${table} (${layout
          .split(" ")
          .map((column) => `${column} TEXT`)
          .join(",")})`,
      );
    db.exec(`
      INSERT INTO empresas.empresas VALUES
        ('00000001','','0000','00','0,00','',''),
        ('00000001','Empresa completa','4120','59','0,00','05',''),
        ('00000002','Empresa estável','2135','50','10000,00','01',''),
        ('00000002','Empresa estável','2135','50','10000,00','01',''),
        ('AB123456','Empresa alfanumérica','4120','59','0,00','05','');
    `);

    const result = transformSnapshot(db);
    expect(result.removed).toBe(2);
    expect(
      db
        .query(
          "SELECT cnpj_basico,typeof(cnpj_basico),razao_social FROM empresas.empresas ORDER BY cnpj_basico",
        )
        .values(),
    ).toEqual([
      [1, "integer", "Empresa completa"],
      [2, "integer", "Empresa estável"],
      ["AB123456", "text", "Empresa alfanumérica"],
    ]);
    expect(
      db
        .query(
          "SELECT source_rowid,score,kept_rowid,kept_score FROM _cnpj_removed ORDER BY source_rowid",
        )
        .values(),
    ).toEqual([
      [1, 3, 2, 5],
      [4, 5, 3, 5],
    ]);
    expect(
      db.query("SELECT removed FROM _cnpj_transform WHERE version=4").get(),
    ).toEqual({ removed: 2 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("duplicate groups keep the earliest top score and reject missing roots without discarding rows", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cnpj-groups-"));
  try {
    using db = await openSnapshot(directory, Object.keys(layouts), true);
    db.exec(
      await Bun.file(join(import.meta.dir, "../lib/cnpj-schema.sql")).text(),
    );
    db.exec(`INSERT INTO empresas.empresas(cnpj_basico,razao_social,porte_empresa) VALUES
      (NULL,'one',''), (NULL,'two',''), ('','one',''), ('','two',''),
      ('AB123456','   ',''), ('AB123456','first','01'), ('AB123456','second','02'),
      (0,'zero',''), (0,NULL,''), (123,'unique','');`);
    expect(() => transformSnapshot(db)).toThrow("Missing empresas.cnpj_basico");
    expect(db.query("SELECT count(*) FROM empresas.empresas").values()).toEqual(
      [[10]],
    );
    db.run("DELETE FROM empresas.empresas WHERE rowid<=4");
    expect(transformSnapshot(db).removed).toBe(3);
    expect(
      db
        .query(
          "SELECT source_rowid,cnpj_basico,score,kept_rowid,kept_score FROM _cnpj_removed ORDER BY source_rowid",
        )
        .values(),
    ).toEqual([
      [5, "AB123456", 0, 6, 2],
      [7, "AB123456", 2, 6, 2],
      [9, "0", 0, 8, 1],
    ]);
    expect(() => db.query("SELECT rowid FROM empresas.empresas")).toThrow();
    expect(
      db
        .query(
          "SELECT cnpj_basico,razao_social FROM empresas.empresas ORDER BY cnpj_basico",
        )
        .values(),
    ).toEqual([
      [0, "zero"],
      [123, "unique"],
      ["AB123456", "first"],
    ]);
    expect(
      db.query("PRAGMA empresas.index_list(empresas)").all(),
    ).toMatchObject([{ origin: "pk", unique: 1 }]);
    expect(transformSnapshot(db).converted).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("v7 migration retains the original audit and drops the secondary company index", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cnpj-v8-"));
  try {
    using db = await openSnapshot(directory, Object.keys(layouts), true);
    db.exec(
      await Bun.file(join(import.meta.dir, "../lib/cnpj-schema.sql")).text(),
    );
    db.exec(`INSERT INTO empresas(cnpj_basico,razao_social) VALUES (2,'old'),(1,'one');
      INSERT INTO empresas(cnpj_basico,razao_social,porte_empresa) VALUES (2,'new',1)`);
    transformSnapshot(db);
    const audit = db.query("SELECT * FROM _cnpj_removed").values();
    expect(audit).toEqual([["empresas", 1, "2", 1, 3, 2]]);
    db.exec(`DELETE FROM _cnpj_transform WHERE version=8;
      CREATE TABLE empresas.staging (${layouts.empresas.split(" ")});
      INSERT INTO empresas.staging(rowid,cnpj_basico,razao_social) VALUES (2,1,'one'),(4,1,'extra');
      INSERT INTO empresas.staging(rowid,cnpj_basico,razao_social,porte_empresa) VALUES (3,2,'new',1);
      DROP TABLE empresas.empresas;
      ALTER TABLE empresas.staging RENAME TO empresas;
      CREATE INDEX empresas.idx_empresas_cnpj_basico ON empresas(cnpj_basico);`);
    expect(() => transformSnapshot(db)).toThrow(/UNIQUE/);
    expect(
      db.query("SELECT max(version) FROM _cnpj_transform").values(),
    ).toEqual([[7]]);
    db.run("UPDATE empresas.empresas SET cnpj_basico='' WHERE rowid=4");
    expect(() => transformSnapshot(db)).toThrow(/CHECK/);
    expect(
      db.query("SELECT max(version) FROM _cnpj_transform").values(),
    ).toEqual([[7]]);
    db.run("DELETE FROM empresas.empresas WHERE rowid=4");
    expect(transformSnapshot(db).converted).toBe(1);
    expect(db.query("SELECT * FROM _cnpj_removed").values()).toEqual(audit);
    expect(
      db
        .query("SELECT razao_social FROM empresas WHERE cnpj_basico=2")
        .values(),
    ).toEqual([["new"]]);
    expect(
      db.query("PRAGMA empresas.index_list(empresas)").all(),
    ).toMatchObject([{ origin: "pk", unique: 1 }]);
    expect(() => db.query("SELECT rowid FROM empresas")).toThrow();
    expect(transformSnapshot(db).converted).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
