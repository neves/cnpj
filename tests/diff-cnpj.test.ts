import { compareTable, createDiffSchema } from "../lib/history/diff.ts";
import { layouts } from "../lib/import/import.ts";
import { openSnapshot } from "../lib/core/snapshot.ts";
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { symlink, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("diff mensal preserva multiplicidade e chaves compostas inteiras", async () => {
  const dir = await mkdtemp(join(tmpdir(), "diff-cnpj-"));
  try {
    await symlink(
      join(import.meta.dir, "../node_modules"),
      join(dir, "node_modules"),
      "dir",
    );
    const tasks = join(dir, "mise-tasks");
    await mkdir(join(tasks, "mes"), { recursive: true });
    await cp(join(import.meta.dir, "../lib"), join(dir, "lib"), {
      recursive: true,
    });
    await cp(
      join(import.meta.dir, "../mise-tasks/mes/comparar.ts"),
      join(tasks, "mes/comparar.ts"),
    );
    const schema = await Bun.file(
      join(import.meta.dir, "../lib/import/schema.sql"),
    ).text();
    for (const month of ["2023-12", "2024-01"]) {
      using db = await openSnapshot(
        join(dir, "data/sqlite", month),
        Object.keys(layouts),
        true,
      );
      db.exec(schema);
      const old = month === "2023-12";
      db.exec(`INSERT INTO empresas(cnpj_basico,razao_social) VALUES
        (1,'igual'),(1,'${old ? "antes" : "depois"}'),(${old ? 2 : 3},'única');
        INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia)
          VALUES (1,1,9,${old ? "NULL" : "''"}),(1,2,80,'igual'),
                 (0,'E08G',12,'${old ? "antes" : "depois"}');
        INSERT INTO socios(cnpj_basico,nome_socio) VALUES (1,'A'),(1,'${old ? "A" : "B"}');`);
      for (const table of ["empresas", "estabelecimentos", "socios"]) {
        db.run(
          `INSERT INTO _cnpj_import(archive,id,rows,done,size,offset)
          SELECT ?,0,count(*),1,100,100 FROM ${table}`,
          [table + "0.zip"],
        );
      }
    }
    const target = join(dir, "data/sqlite", "2024-01", "diff.sqlite");
    function run(month = "2024-01") {
      return Bun.spawnSync([
        Bun.argv[0],
        join(tasks, "mes/comparar.ts"),
        month,
      ]);
    }
    expect(run("2024-02").exitCode).not.toBe(0);
    expect(await Bun.file(target).exists()).toBe(false);
    const result = run();
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
    expect(run().exitCode).toBe(0);
    using diff = new Database(target, { readonly: true });
    expect(
      diff.query("SELECT name FROM sqlite_schema WHERE name='mudancas'").get(),
    ).toBeNull();
    for (const [table, fields] of Object.entries(layouts)) {
      expect(
        diff
          .query(`SELECT name,type FROM pragma_table_info('${table}')`)
          .values(),
      ).toEqual(
        [...fields.split(" "), "mudanca_id", "evento"].map((field) => [
          field,
          "",
        ]),
      );
    }
    expect(diff.query("SELECT * FROM competencias").values()).toEqual([
      ["2023-12", "2024-01"],
    ]);
    expect(
      diff.query("SELECT * FROM resumo ORDER BY tabela,operacao").values(),
    ).toEqual([
      ["empresas", "alteracao", 1],
      ["empresas", "exclusao", 1],
      ["empresas", "inclusao", 1],
      ["estabelecimentos", "alteracao", 1],
      ["socios", "exclusao", 1],
      ["socios", "inclusao", 1],
    ]);
    expect(
      diff
        .query(
          "SELECT cnpj_basico,cnpj_ordem,cnpj_dv,mudanca_id,evento,nome_fantasia FROM estabelecimentos ORDER BY evento",
        )
        .values(),
    ).toEqual([
      [1, 1, 9, 1, 2, null],
      [1, 1, 9, 1, 3, ""],
    ]);
    expect(
      diff
        .query(
          "SELECT a.razao_social,b.razao_social FROM empresas a JOIN empresas b USING(cnpj_basico,mudanca_id) WHERE a.evento=2 AND b.evento=3",
        )
        .values(),
    ).toEqual([["antes", "depois"]]);
    // Changing one data file invalidates a resumable diff even when the
    // manifest, month directory, and row counts are unchanged.
    {
      using changed = new Database(
        join(dir, "data/sqlite", "2024-01", "empresas.sqlite"),
      );
      changed.run(
        "UPDATE empresas SET razao_social='editada' WHERE cnpj_basico=3",
      );
    }
    const stale = run();
    expect(stale.exitCode).not.toBe(0);
    expect(stale.stderr.toString()).toContain("bases de origem mudaram");
    using broken = new Database(
      join(dir, "data/sqlite", "2024-01", "_cnpj_import.sqlite"),
    );
    broken.run("UPDATE _cnpj_import SET rows=0");
    await rm(target);
    expect(run().exitCode).not.toBe(0);
    expect(await Bun.file(target).exists()).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("SQL preserva saldos repetidos, chaves nulas e pares ambíguos", () => {
  using db = new Database(":memory:");
  db.exec(`
    ATTACH ':memory:' AS anterior;
    ATTACH ':memory:' AS atual;
    CREATE TABLE anterior.cnaes(codigo INTEGER,descricao TEXT);
    CREATE TABLE atual.cnaes(codigo INTEGER,descricao TEXT);
    INSERT INTO anterior.cnaes VALUES
      (1,'A'), (1,'A'), (1,'A'), (2,'X'), (2,'Y'), (NULL,'antes'), (3,NULL);
    INSERT INTO atual.cnaes VALUES
      (1,'A'), (1,'B'), (2,'Z'), (2,'Z'), (NULL,'depois'), (3,NULL);
  `);
  createDiffSchema(db);
  compareTable(db, "cnaes", 7, 6);
  expect(
    db
      .query(
        `
    SELECT codigo,evento,descricao,count(*) FROM cnaes GROUP BY 1,2,3 ORDER BY 1,2,3
  `,
      )
      .values(),
  ).toEqual([
    [null, 2, "antes", 1],
    [null, 3, "depois", 1],
    [1, 0, "A", 2],
    [1, 1, "B", 1],
    [2, 0, "X", 1],
    [2, 0, "Y", 1],
    [2, 1, "Z", 2],
  ]);
});

test("SQL compara chaves únicas sem confundir NULL, texto vazio e ausência", () => {
  using db = new Database(":memory:");
  db.exec(`
    ATTACH ':memory:' AS anterior;
    ATTACH ':memory:' AS atual;
    CREATE TABLE anterior.paises(codigo INTEGER,descricao TEXT);
    CREATE TABLE atual.paises(codigo INTEGER,descricao TEXT);
    INSERT INTO anterior.paises VALUES (1,NULL), (2,NULL), ('AB','igual'), ('CD','antigo');
    INSERT INTO atual.paises VALUES (1,''), (3,NULL), ('AB','igual'), ('CD','novo');
  `);
  createDiffSchema(db);
  compareTable(db, "paises", 4, 4);
  expect(
    db
      .query(
        `
    SELECT codigo,evento,descricao FROM paises ORDER BY codigo,evento
  `,
      )
      .values(),
  ).toEqual([
    [1, 2, null],
    [1, 3, ""],
    [2, 0, null],
    [3, 1, null],
    ["CD", 2, "antigo"],
    ["CD", 3, "novo"],
  ]);
});
