import { Database, constants } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  keyFields,
  hashIndex,
  indexedRowCount,
  type HashIndex,
} from "../lib/core/hash.ts";
import { compareTable, createDiffSchema } from "../lib/history/diff.ts";
import { hashBackend } from "../lib/core/native.ts";
import { layouts } from "../lib/core/layout.ts";
import { readonlyUri } from "../lib/core/snapshot.ts";

type Table = keyof typeof layouts;
async function snapshot(
  dir: string,
  name: string,
  table: Table,
  rows: string,
  roots?: number[],
) {
  const folder = join(dir, name);
  await mkdir(folder, { recursive: true });
  const path = join(folder, table + ".sqlite");
  using db = new Database(path);
  db.exec(
    `CREATE TABLE ${table}(${layouts[table].split(" ").join(",")}); INSERT INTO ${table} ${rows}`,
  );
  if (roots) {
    const bits = Buffer.alloc(12_500_000);
    for (const n of roots) bits[n >> 3] |= 1 << (n & 7);
    await Bun.write(join(folder, "cnpj.bitmap"), bits);
  }
  return path;
}

function changes(
  table: Table,
  paths: string[],
  indexes: [HashIndex, HashIndex],
  counts: number[],
) {
  using db = new Database(
    ":memory:",
    constants.SQLITE_OPEN_URI |
      constants.SQLITE_OPEN_READWRITE |
      constants.SQLITE_OPEN_CREATE,
  );
  for (const [i, name] of [
    "anterior",
    "atual",
    "hash_old",
    "hash_new",
  ].entries())
    db.query(`ATTACH ? AS ${name}`).run(
      readonlyUri(i < 2 ? paths[i] : indexes[i - 2].path),
    );
  createDiffSchema(db);
  const read = () =>
    db
      .query(
        `SELECT * FROM main.${table} ORDER BY ${keyFields(table)},mudanca_id,evento`,
      )
      .values();
  compareTable(db, table, counts[0], counts[1]);
  const expected = read();
  db.run(`DELETE FROM main.${table}`);
  compareTable(db, table, counts[0], counts[1], indexes);
  expect(read()).toEqual(expected);
  return db
    .query(
      `SELECT ${keyFields(table)},evento FROM main.${table} WHERE evento<>3 ORDER BY ${keyFields(table)},evento`,
    )
    .values();
}

test("establishment diffs recognize equivalent CNAE and street type encodings", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-cnae-secundaria-"));
  try {
    const table = "estabelecimentos";
    const cols = "(cnpj_basico,cnpj_ordem,cnpj_dv,cnae_fiscal_secundaria,tipo_logradouro) VALUES ";
    const a = await snapshot(
      dir, "a", table,
      cols + "(1,1,0,'0111301','RUA'),(2,1,0,'0111301,0111302','AVENIDA'),(3,1,0,'','PRACA')",
    );
    const b = await snapshot(
      dir, "b", table,
      cols + "(1,1,0,111301,0),(2,1,0,'0111301',1),(3,1,0,'',8)",
    );
    const before = (await hashIndex(a, table, 3))!;
    const after = (await hashIndex(b, table, 3))!;
    expect(changes(table, [a, b], [before, after], [3, 3])).toEqual([
      [2, 1, 0, 2],
      [3, 1, 0, 2],
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("hash excludes keys, preserves boundaries and uses only validated company bitmaps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-cnpj-"));
  try {
    const cols = "(cnpj_basico,razao_social,natureza_juridica) VALUES ";
    const a = await snapshot(
      dir,
      "a",
      "empresas",
      cols +
        "(0,'X','a'),(7,'X','a'),(8,'a'||char(10)||'b','c'),(12,NULL,''),(99999999,'old','')",
      [0, 7, 8, 12, 99999999],
    );
    const b = await snapshot(
      dir,
      "b",
      "empresas",
      cols + "(0,'X','a'),(8,'a','b'||char(10)||'c'),(9,'X','a'),(12,'','')",
      [0, 8, 9, 12],
    );
    const expectedBitmap = await Bun.file(
      join(dir, "a", "cnpj.bitmap"),
    ).bytes();
    expect(await indexedRowCount(a, "empresas")).toBeUndefined();
    const old = (await hashIndex(a, "empresas", 5))!;
    expect(await indexedRowCount(a, "empresas")).toBe(5);
    const current = (await hashIndex(b, "empresas", 4))!;
    expect(Buffer.from(old.bitmap!).equals(expectedBitmap)).toBe(true);
    expect(current.bitmap).toBeDefined();
    {
      using db = new Database(old.path, { readonly: true });
      expect(
        db
          .query(
            "SELECT count(distinct row_hash) FROM empresas WHERE cnpj_basico IN (0,7)",
          )
          .values(),
      ).toEqual([[1]]);
    }
    const result = changes("empresas", [a, b], [old, current], [5, 4]);
    expect(result).toEqual([
      [7, 0],
      [8, 2],
      [9, 1],
      [12, 2],
      [99999999, 0],
    ]);
    const stamp = (await stat(current.path)).mtimeMs;
    await Bun.write(join(dir, "b", "cnpj.bitmap"), Buffer.alloc(12_500_000));
    const bitmapPath = join(dir, "b", "cnpj.bitmap");
    for (const missing of [false, true]) {
      if (missing) await rm(bitmapPath);
      const repaired = (await hashIndex(b, "empresas", 4))!;
      expect(Buffer.from(repaired.bitmap!).equals(current.bitmap!)).toBe(true);
      expect(
        Buffer.from(await Bun.file(bitmapPath).bytes()).equals(current.bitmap!),
      ).toBe(true);
      expect((await stat(current.path)).mtimeMs).toBe(stamp);
      expect(changes("empresas", [a, b], [old, repaired], [5, 4])).toEqual(
        result,
      );
    }
    expect(
      changes(
        "empresas",
        [a, b],
        [old, { ...current, bitmap: undefined }],
        [5, 4],
      ),
    ).toEqual(result);
    {
      using db = new Database(b);
      db.run("UPDATE empresas SET razao_social='Y' WHERE cnpj_basico=0");
    }
    await utimes(b, new Date(), new Date(Date.now() + 2000));
    expect(await indexedRowCount(b, "empresas")).toBeUndefined();
    const updated = (await hashIndex(b, "empresas", 4))!;
    // The same cache path now refers to a different generation.
    expect(() => changes("empresas", [a, b], [old, current], [5, 4])).toThrow(
      "Hash index changed",
    );
    expect(changes("empresas", [a, b], [old, updated], [5, 4])).toContainEqual([
      0, 2,
    ]);
    await expect(hashIndex(b, "empresas", 3)).rejects.toThrow(
      "Contagem diverge",
    );
    {
      using db = new Database(b);
      db.run("UPDATE empresas SET cnpj_basico='AB123456' WHERE cnpj_basico=0");
    }
    expect((await hashIndex(b, "empresas", 4))!.bitmap).toBeDefined();
    expect(await Bun.file(bitmapPath).exists()).toBe(true);
    expect(
      changes(
        "empresas",
        [a, b],
        [old, (await hashIndex(b, "empresas", 4))!],
        [5, 4],
      ),
    ).toContainEqual([0, 0]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("exclude non-decimal roots and keep the legacy fallback for invalid numeric storage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-roots-"));
  try {
    for (const [i, value] of [
      "'AB123456'",
      "'123'",
      "-1",
      "100000000",
      "2.5",
    ].entries()) {
      const path = await snapshot(
        dir,
        String(i),
        "empresas",
        "(cnpj_basico) VALUES (0),(" + value + "),(7)",
      );
      const index = (await hashIndex(path, "empresas", 3))!;
      const excluded = [0, 2, 4].includes(i);
      expect(!!index.bitmap).toBe(excluded);
      expect(await Bun.file(join(dir, String(i), "cnpj.bitmap")).exists()).toBe(
        excluded,
      );
      using db = new Database(index.path, { readonly: true });
      expect(db.query("SELECT count(*) FROM empresas").values()).toEqual([[excluded ? 2 : 3]]);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a cache replaced by another hash backend cannot produce false updates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-swap-"));
  try {
    const row = "(codigo,descricao) VALUES (1,'same')";
    const a = await snapshot(dir, "a", "cnaes", row);
    const b = await snapshot(dir, "b", "cnaes", row);
    const old = (await hashIndex(a, "cnaes", 1))!;
    const current = (await hashIndex(b, "cnaes", 1))!;
    expect(changes("cnaes", [a, b], [old, current], [1, 1])).toEqual([]);
    {
      using db = new Database(old.path);
      db.exec(
        "UPDATE metadata SET signature='different backend'; UPDATE cnaes SET row_hash=0",
      );
    }
    expect(() => changes("cnaes", [a, b], [old, current], [1, 1])).toThrow(
      "Hash index changed",
    );
    const rebuilt = (await hashIndex(a, "cnaes", 1))!;
    expect(changes("cnaes", [a, b], [rebuilt, current], [1, 1])).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("branch changes and repeated partners are independent of company root presence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-cnpj-"));
  try {
    const branches = "(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia) VALUES ";
    const a = await snapshot(
      dir,
      "a",
      "estabelecimentos",
      branches + "(5,1,1,'A'),(5,2,2,'A')",
    );
    const b = await snapshot(
      dir,
      "b",
      "estabelecimentos",
      branches + "(5,1,1,'B'),(5,3,3,'A')",
    );
    const old = (await hashIndex(a, "estabelecimentos", 2))!;
    const current = (await hashIndex(b, "estabelecimentos", 2))!;
    expect(changes("estabelecimentos", [a, b], [old, current], [2, 2])).toEqual(
      [
        [5, 1, 1, 2],
        [5, 2, 2, 0],
        [5, 3, 3, 1],
      ],
    );
    const partners = "(cnpj_basico,nome_socio) VALUES ";
    const p = await snapshot(
      dir,
      "a",
      "socios",
      partners + "(1,'A'),(1,'A'),(1,'B'),(2,'X'),(2,'Y')",
    );
    const q = await snapshot(
      dir,
      "b",
      "socios",
      partners + "(1,'A'),(1,'B'),(2,'Y'),(2,'X'),(3,'C'),(3,'C')",
    );
    expect(
      changes(
        "socios",
        [p, q],
        [
          (await hashIndex(p, "socios", 5))!,
          (await hashIndex(q, "socios", 6))!,
        ],
        [5, 6],
      ),
    ).toEqual([
      [1, 0],
      [3, 1],
      [3, 1],
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a change in check digits replaces the full CNPJ (ADR 0001)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-cnpj-"));
  try {
    const table = "estabelecimentos";
    const cols = "(cnpj_basico,cnpj_ordem,cnpj_dv) VALUES ";
    const a = await snapshot(dir, "a", table, cols + "(5,1,12)");
    const b = await snapshot(dir, "b", table, cols + "(5,1,13)");
    const old = (await hashIndex(a, table, 1))!;
    const current = (await hashIndex(b, table, 1))!;
    expect(changes(table, [a, b], [old, current], [1, 1])).toEqual([
      [5, 1, 12, 0],
      [5, 1, 13, 1],
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ordered differences preserve mixed key types and changed partner counts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-cnpj-"));
  try {
    const table = "socios";
    const cols = "(cnpj_basico,nome_socio) VALUES ";
    const a = await snapshot(
      dir,
      "a",
      table,
      cols + "(1,'A'),(1,'A'),(1,'B'),('1','X'),('AB123456','Z')",
    );
    const b = await snapshot(
      dir,
      "b",
      table,
      cols +
        "(1,'A'),(1,'B'),(1,'B'),('1','X'),('AB123456','Z'),('AB123456','Z')",
    );
    const prev = (await hashIndex(a, table, 5))!;
    const next = (await hashIndex(b, table, 6))!;
    expect(await indexedRowCount(b, table)).toBe(6);
    expect(changes(table, [a, b], [prev, next], [5, 6])).toEqual([
      [1, 0],
      [1, 1],
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("hash encoding preserves type, boundaries, embedded NULs and long UTF-8 values", async () => {
  using db = new Database(":memory:");
  const backend = await hashBackend();
  const hash = await backend.install(db);
  const fields = [
    "NULL, ''",
    "'', NULL",
    "1, ''",
    "'1', ''",
    "'ab','c'",
    "'a','bc'",
    "'a'||char(0)||'b','c'",
    "'a'||char(0)||'c','c'",
    "printf('%4096s','ç'),'a'",
    "printf('%4096s','ç'),'b'",
    "9223372036854775807,''",
    "9223372036854775806,''",
  ];
  const values = fields.map(
    (pair) => db.query(`SELECT CAST(${hash(pair)} AS TEXT)`).values()[0][0],
  );
  expect(new Set(values).size).toBe(fields.length);
});
