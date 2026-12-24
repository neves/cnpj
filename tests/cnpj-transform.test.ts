import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { copyFile, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { layouts } from "../lib/core/layout.ts";
import { openSnapshot } from "../lib/core/snapshot.ts";
import { transformFiles, transformSnapshot } from "../lib/import/transform.ts";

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
      await Bun.file(join(import.meta.dir, "../lib/import/schema.sql")).text(),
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
      await Bun.file(join(import.meta.dir, "../lib/import/schema.sql")).text(),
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

test("file rebuild rolls back conflicts and resumes between the two renames", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cnpj-publish-"));
  const path = (table: string) => join(directory, table + ".sqlite");
  const schema = await Bun.file(
    join(import.meta.dir, "../lib/import/schema.sql"),
  ).text();
  try {
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(schema);
      db.exec(`
        INSERT INTO empresas(cnpj_basico) VALUES (1);
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia,data_situacao_cadastral)
          VALUES (1,1,9,'B',20060101),(1,1,9,'A',20060101);
      `);
    }
    await expect(transformFiles(directory)).rejects.toThrow(
      "Conflicting estabelecimentos",
    );
    const baseline = path("baseline");
    using reference = new Database(baseline);
    reference.exec(`
      CREATE TABLE estabelecimentos (${layouts.estabelecimentos.split(" ").join(", ")},
        PRIMARY KEY(cnpj_basico,cnpj_ordem,cnpj_dv)) WITHOUT ROWID;
    `);
    await expect(transformFiles(directory, baseline)).rejects.toThrow(
      "Conflicting estabelecimentos",
    );
    reference.run(`
      INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia,data_situacao_cadastral)
      VALUES (1,1,9,'B',20060101),(2,1,9,'previous',20060101),(3,1,9,'reference',20060101);
    `);
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(`
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia)
          VALUES (1,1,9,'C');
      `);
    }
    await expect(transformFiles(directory, baseline)).rejects.toThrow(
      "Conflicting estabelecimentos",
    );
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      expect(db.query("SELECT rowid FROM empresas").values()).toEqual([[1]]);
      expect(db.query("SELECT rowid FROM estabelecimentos").values()).toEqual([
        [1],
        [2],
        [3],
      ]);
      db.exec(`
        DELETE FROM estabelecimentos WHERE rowid=3;
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia,data_situacao_cadastral)
          VALUES (2,1,9,'older',20241121),(2,1,9,'newer',20241121);
        CREATE TRIGGER stop_publish BEFORE INSERT ON _cnpj_transform WHEN new.version=8
        BEGIN SELECT raise(ABORT,'stop publication'); END;
      `);
    }
    await expect(transformFiles(directory, baseline, true)).rejects.toThrow(
      /Conflicting estabelecimentos.*"cnpj_basico":2/,
    );
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(`
        UPDATE estabelecimentos SET data_situacao_cadastral=20241122 WHERE nome_fantasia='newer';
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia,data_situacao_cadastral)
          VALUES (3,1,9,'new name',20060101),(3,1,9,'other name',20060101);
      `);
    }
    await expect(transformFiles(directory, baseline, true, true)).rejects.toThrow(
      /Conflicting estabelecimentos.*"cnpj_basico":3/,
    );
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(`
        UPDATE estabelecimentos SET nome_fantasia='reference', correio_eletronico='new@example.test'
        WHERE nome_fantasia='other name';
      `);
    }
    await copyFile(path("estabelecimentos"), path("staging"));
    await expect(transformFiles(directory, baseline, true, true)).rejects.toThrow(
      "stop publication",
    );
    // Reproduce the state just after the first rename, before the second.
    await rename(path("estabelecimentos"), path(".estabelecimentos.final"));
    await rename(path("staging"), path("estabelecimentos"));
    const first = await stat(path("empresas"));
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(schema);
      db.exec("DROP TRIGGER stop_publish");
      expect(
        db.query("SELECT max(version) FROM _cnpj_transform").values(),
      ).toEqual([[7]]);
    }
    expect((await transformFiles(directory)).establishmentsRemoved).toBe(3);
    expect((await stat(path("empresas"))).ino).toBe(first.ino);
    expect((await transformFiles(directory)).converted).toBe(0);
    using db = await openSnapshot(directory, Object.keys(layouts));
    expect(
      db
        .query(
          "SELECT source_rowid,kept_rowid,approved_conflict,resolution FROM _cnpj_estabelecimentos_removed ORDER BY source_rowid",
        )
        .values(),
    ).toEqual([
      [1, 2, 1, "baseline"],
      [3, 4, 1, "latest_status_date"],
      [6, 5, 1, "merged_status_tie"],
    ]);
    expect(
      db.query("SELECT nome_fantasia, correio_eletronico FROM estabelecimentos").values(),
    ).toEqual([["A", null], ["newer", null], ["new name", "new@example.test"]]);
    expect(
      db.query("SELECT max(version) FROM _cnpj_transform").values(),
    ).toEqual([[8]]);
    expect(db.query("PRAGMA estabelecimentos.freelist_count").values()).toEqual(
      [[0]],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an archive-copy approval applies only to the verified source pair", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cnpj-archive-copy-"));
  const baseline = join(directory, "baseline.sqlite");
  try {
    let pair: (number | string | null)[][];
    {
      using db = await openSnapshot(directory, Object.keys(layouts), true);
      db.exec(await Bun.file(join(import.meta.dir, "../lib/import/schema.sql")).text());
      db.exec(`
        INSERT INTO _cnpj_import(archive,id,member,size,crc,rows,offset,done)
          VALUES ('Estabelecimentos2.zip',0,'current',1,0,1,1,1),
            ('Estabelecimentos3.zip',0,'stale',1,0,1,1,1);
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia)
          VALUES (1,1,9,'current'),(1,1,9,'old');
      `);
      pair = db.query("SELECT * FROM estabelecimentos ORDER BY rowid").values() as typeof pair;
    }
    using old = new Database(baseline);
    old.exec(`
      CREATE TABLE estabelecimentos (${layouts.estabelecimentos.split(" ").join(", ")},
        PRIMARY KEY(cnpj_basico,cnpj_ordem,cnpj_dv)) WITHOUT ROWID;
    `);
    const copy = {
      sourceRowid: 2,
      keptRowid: 1,
      archivedValues: pair[1],
      keptValues: pair[0],
      source: { archive: "Estabelecimentos3.zip", member: "stale", line: 1 },
      reference: { release: "2024-10-16", archive: "Estabelecimentos4.zip", member: "reference", line: 3, crc32: "01234567" },
    };
    await expect(transformFiles(directory, baseline, true, true, [
      { ...copy, keptValues: copy.archivedValues },
    ])).rejects.toThrow("Invalid archive-copy approval");
    expect((await transformFiles(directory, baseline, true, true, [copy])).establishmentsRemoved).toBe(1);
    using db = await openSnapshot(directory, Object.keys(layouts));
    expect(db.query("SELECT nome_fantasia FROM estabelecimentos").values()).toEqual([["current"]]);
    expect(db.query(`
      SELECT source_rowid, kept_rowid, resolution, json_extract(archive_evidence, '$.reference.archive')
      FROM _cnpj_estabelecimentos_removed
    `).values()).toEqual([[2, 1, "archived_copy", "Estabelecimentos4.zip"]]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
