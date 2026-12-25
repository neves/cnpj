import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layouts } from "../lib/core/layout.ts";
import { transformSnapshot } from "../lib/import/transform.ts";

test("Bun and shell importers store the same explicit SQLite values", async () => {
  const root = await mkdtemp(join(tmpdir(), "cnpj-storage-"));
  const zips = join(root, "zips");
  try {
    await mkdir(zips);
    const tasks = join(import.meta.dir, "../mise-tasks");
    const run = (...cmd: string[]) => {
      const proc = Bun.spawnSync(cmd, { cwd: root });
      if (proc.exitCode !== 0)
        throw new Error(proc.stderr.toString() + proc.stdout.toString());
    };
    const archive = async (name: string, values: string[]) => {
      await Bun.write(join(root, "data.csv"), values.join(";") + "\n");
      run("zip", "-q", join(zips, name + ".zip"), "data.csv");
    };
    await archive("Empresas0", ["00000001", "parcial", "", "", "", "", ""]);
    await archive("Empresas1", [
      "00000001",
      "123",
      "0001",
      "02",
      "-10,50",
      "05",
      "",
    ]);
    await archive("Simples", [
      "00000001",
      "S",
      "20230102",
      "",
      "N",
      "00000000",
      "",
    ]);
    await archive("Socios0", [
      "00000001",
      "2",
      "123",
      "***012345**",
      "01",
      "",
      "",
      "00123456789",
      "",
      "",
      "0",
    ]);
    await archive("Cnaes", ["0001234", "123"]);
    const sample: Record<string, string> = {
      cnpj_basico: "12300004",
      cnpj_ordem: "0001",
      cnpj_dv: "09",
      cnae_fiscal_secundaria: "0111301",
      tipo_logradouro: "RUA",
      numero: "0000",
      cep: "01234567",
      ddd_1: "11",
      telefone_1: "987654321",
      telefone_2: "AB123456",
      fax: "9223372036854775808",
    };
    await archive(
      "Estabelecimentos0",
      layouts.estabelecimentos.split(" ").map((c) => sample[c] ?? ""),
    );
    for (const binary of ["dev/importar-bun.ts", "base/importar"]) {
      const dir = join(root, binary.replace("/", "-"));
      run(
        binary.endsWith(".ts") ? "bun" : "bash",
        join(tasks, binary),
        zips,
        dir,
      );
      run("bun", join(tasks, "base/validar.ts"), "--full", zips, dir);
      using ledger = new Database(join(dir, "_cnpj_import.sqlite"), {
        readonly: true,
      });
      expect(
        ledger
          .query(
            "SELECT source_rowid,cnpj_basico,kept_rowid FROM _cnpj_removed",
          )
          .values(),
      ).toEqual([[1, "1", 2]]);
      const bits = await Bun.file(join(dir, "cnpj.bitmap")).bytes();
      expect(bits.length).toBe(12500000);
      expect(bits[0]).toBe(2);
      for (const table of Object.keys(layouts)) {
        using cache = new Database(
          join(dir, ".diff-index", table + ".sqlite"),
          { readonly: true },
        );
        expect(cache.query("SELECT rows FROM metadata").values()).toEqual([
          [
            [
              "empresas",
              "simples",
              "socios",
              "estabelecimentos",
              "cnaes",
            ].includes(table)
              ? 1
              : 0,
          ],
        ]);
      }
      const read = (table: string, cols = "*") => {
        using db = new Database(join(dir, table + ".sqlite"), {
          readonly: true,
        });
        expect(
          db
            .query(`SELECT DISTINCT type FROM pragma_table_info('${table}')`)
            .values(),
        ).toEqual([[""]]);
        return db.query(`SELECT ${cols} FROM ${table}`).values()[0];
      };
      using companies = new Database(join(dir, "empresas.sqlite"), {
        readonly: true,
      });
      expect(companies.query("PRAGMA freelist_count").values()).toEqual([[0]]);
      expect(() => companies.query("SELECT rowid FROM empresas")).toThrow();
      expect(read("empresas")).toEqual([1, "123", 1, 2, -11, "05", ""]);
      expect(read("simples")).toEqual([1, 1, 20230102, "", 0, 0, ""]);
      expect(read("socios")).toEqual([
        1,
        2,
        "123",
        12345,
        1,
        "",
        "",
        1000123456789,
        "",
        "",
        0,
      ]);
      expect(read("cnaes")).toEqual([1234, "123"]);
      expect(read("estabelecimentos", Object.keys(sample).join(","))).toEqual([
        12300004,
        1,
        9,
        111301,
        0,
        "0000",
        "01234567",
        11,
        987654321,
        "AB123456",
        "9223372036854775808",
      ]);
      await archive("Empresas2", ["00000002", "extra", "", "", "", "", ""]);
      try {
        const attempt = Bun.spawnSync([
          binary.endsWith(".ts") ? "bun" : "bash",
          join(tasks, binary),
          zips,
          dir,
        ]);
        expect(attempt.exitCode).not.toBe(0);
        expect(attempt.stderr.toString()).toMatch(
          /inventory changed|archive_inventory_changed/,
        );
        expect(
          companies.query("SELECT count(*) FROM empresas").values(),
        ).toEqual([[1]]);
        expect(
          ledger
            .query("SELECT 1 FROM _cnpj_import WHERE archive='Empresas2.zip'")
            .get(),
        ).toBeNull();
      } finally {
        await rm(join(zips, "Empresas2.zip"));
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("v5 migration preserves encoded IDs and creates the company PK", () => {
  using db = new Database(":memory:");
  for (const [table, layout] of Object.entries(layouts)) {
    const pk = table === "estabelecimentos";
    db.exec(`ATTACH ':memory:' AS ${table};
 CREATE TABLE ${table}.${table} (${layout.split(" ").map((c) => c + " INTEGER")}${pk ? ", PRIMARY KEY(cnpj_basico,cnpj_ordem,cnpj_dv)) WITHOUT ROWID" : ")"};`);
  }
  db.exec(`CREATE TABLE _cnpj_transform(version INTEGER PRIMARY KEY,policy,removed);
 INSERT INTO _cnpj_transform VALUES (4,'',1),(5,'',2);
 INSERT INTO empresas(rowid,cnpj_basico) VALUES (5,1);
 INSERT INTO socios(cnpj_basico,cnpj_cpf_socio) VALUES (1,1000123456789);
 INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv) VALUES (1,2,3);
 INSERT INTO simples(cnpj_basico,opcao_simples,opcao_mei) VALUES (1,'N','X');`);
  expect(transformSnapshot(db)).toEqual({
    converted: 10,
    removed: 1,
    establishmentsRemoved: 2,
  });
  expect(transformSnapshot(db).converted).toBe(0);
  expect(() => db.query("SELECT rowid FROM empresas")).toThrow();
  expect(db.query("SELECT cnpj_basico FROM empresas").values()).toEqual([[1]]);
  expect(db.query("SELECT cnpj_cpf_socio FROM socios").values()).toEqual([
    [1000123456789],
  ]);
  expect(
    db.query("SELECT opcao_simples,opcao_mei FROM simples").values(),
  ).toEqual([[0, "X"]]);
  expect(() => db.query("SELECT rowid FROM estabelecimentos")).toThrow();
});

test("v7 rejects duplicate or NULL Simples roots without losing the v6 rows", async () => {
  using db = new Database(":memory:");
  for (const table of Object.keys(layouts))
    db.exec(`ATTACH ':memory:' AS ${table}`);
  db.exec(
    await Bun.file(join(import.meta.dir, "../lib/import/schema.sql")).text(),
  );
  transformSnapshot(db);
  db.exec(`DELETE FROM _cnpj_transform WHERE version>=7;
    DROP TABLE _cnpj_numeric_excluded;
    DROP TABLE simples.simples;
    CREATE TABLE simples.simples (${layouts.simples.split(" ")});
    CREATE INDEX simples.idx_simples_cnpj_basico ON simples(cnpj_basico);
    INSERT INTO simples.simples(cnpj_basico,opcao_simples) VALUES (1,0),(1,1),(NULL,1),('AB123456',1)`);
  expect(() => transformSnapshot(db)).toThrow(/UNIQUE/);
  expect(db.query("SELECT count(*) FROM simples.simples").values()).toEqual([
    [3],
  ]);
  db.run("DELETE FROM simples.simples WHERE rowid=2");
  expect(() => transformSnapshot(db)).toThrow(/NOT NULL/);
  expect(db.query("SELECT max(version) FROM _cnpj_transform").values()).toEqual(
    [[6]],
  );
  db.run("DELETE FROM simples.simples WHERE cnpj_basico IS NULL");
  expect(transformSnapshot(db).converted).toBe(1);
  expect(
    db
      .query(
        "SELECT cnpj_basico,opcao_simples FROM simples.simples ORDER BY cnpj_basico",
      )
      .values(),
  ).toEqual([
    [1, 0],
  ]);
  expect(db.query("PRAGMA simples.index_list(simples)").all()).toMatchObject([
    { origin: "pk", unique: 1 },
  ]);
  expect(() => db.query("SELECT rowid FROM simples.simples")).toThrow();
  expect(transformSnapshot(db).converted).toBe(0);
});
