#!/usr/bin/env bun
import { Database } from "bun:sqlite";
import { indexedRowCount } from "../lib/cnpj-hash.ts";
import {
  defaultSnapshot,
  openSnapshot,
  snapshotFile,
} from "../lib/cnpj-snapshot.ts";
import { storageValues } from "../lib/cnpj-layout.ts";
import { resolve } from "node:path";
import { csvBatches } from "../lib/cnpj-archive.ts";
import { discover, layouts } from "./import-cnpj.js";

type Table = keyof typeof layouts;
type Member = {
  archive: string;
  path: string;
  table: Table;
  id: number;
  member: string;
  size: number;
  crc: number;
};
type Checkpoint = {
  archive: string;
  id: number;
  member: string;
  size: number;
  crc: number;
  done: number;
  offset: number;
  rows: number;
};
type RemovedRow = {
  source_rowid: number;
  cnpj_basico: string;
  score: number;
  kept_rowid: number;
  kept_score: number;
};

async function compareRows(
  db: Database,
  j: Member,
  start: number,
  count: number,
  complete: boolean,
  removed: Map<number, RemovedRow>,
  keptRoots: Map<number, string>,
) {
  const columns = layouts[j.table].split(" ");
  const normalize = db.query(`SELECT ${storageValues(j.table, true)}`);
  const keyWidth =
    j.table === "estabelecimentos"
      ? 3
      : j.table === "simples" || j.table === "empresas"
        ? 1
        : 0;
  const query = db.query(
    keyWidth
      ? `SELECT * FROM ${j.table} WHERE ${columns
          .slice(0, keyWidth)
          .map((c) => c + "=?")
          .join(" AND ")}`
      : `SELECT rowid, * FROM ${j.table} WHERE rowid BETWEEN ? AND ? ORDER BY rowid`,
  );
  const limit = complete ? count : Math.min(count, 64);
  let seen = 0;
  try {
    for await (const [, csv] of csvBatches(
      j.path,
      j.member,
      0,
      Math.max(1, Math.min(limit, 2048)),
    )) {
      const first = start + seen;
      const sqlite = keyWidth
        ? []
        : query.values(first, first + csv.length - 1);
      let actualIndex = 0;
      for (const [k, row] of csv.entries()) {
        const sourceRowid = first + k;
        const removedRow = removed.get(sourceRowid);
        if (removedRow) {
          const key = row[columns.indexOf("cnpj_basico")];
          const normalizedKey = /^\d+$/.test(key) ? String(Number(key)) : key;
          const score = row
            .slice(1)
            .reduce((n, value) => n + Number(value.trim() !== ""), 0);
          if (
            normalizedKey !== removedRow.cnpj_basico ||
            score !== removedRow.score
          )
            throw new Error(
              `Invalid removed-row record: ${j.table} rowid ${sourceRowid}`,
            );
          continue;
        }
        const where = `${j.archive}/${j.member} row ${seen + k + 1} (${j.table} rowid ${sourceRowid})`;
        if (row.length !== columns.length)
          throw new Error(`CSV width mismatch: ${where}`);
        const expected = normalize.values(...row)[0];
        if (
          j.table === "empresas" &&
          keptRoots.has(sourceRowid) &&
          keptRoots.get(sourceRowid) !== String(expected[0])
        )
          throw new Error(`Invalid retained company position: ${where}`);
        const actual = keyWidth
          ? query.values(...expected.slice(0, keyWidth))[0]
          : sqlite[actualIndex++];
        if (!actual || (!keyWidth && actual[0] !== sourceRowid))
          throw new Error(`Missing SQLite row: ${where}`);
        const offset = keyWidth ? 0 : 1;
        const field = expected.findIndex(
          (value, c) => value !== actual[c + offset],
        );
        if (field !== -1)
          throw new Error(`Value mismatch: ${where}, column ${columns[field]}`);
      }
      seen += csv.length;
      if (seen >= limit) break;
    }
    if (seen !== (complete ? count : Math.min(count, 64)))
      throw new Error(`CSV row count mismatch in ${j.archive}/${j.member}`);
    return (
      seen -
      [...removed.keys()].filter(
        (rowid) => rowid >= start && rowid < start + seen,
      ).length
    );
  } finally {
    normalize.finalize();
    query.finalize();
  }
}

async function main() {
  const args = Bun.argv.slice(2);
  if (args.includes("--help")) {
    console.log(
      "Usage: bun check-cnpj.ts [--full | --indexed-counts] [archive-directory] [snapshot-directory]\nDefault: check ZIP directory metadata, checkpoints, schemas, actual table counts, and CSV samples.\n--full: stream and compare every CSV value against the snapshot.\n--indexed-counts: reuse counts from matching hash indexes.",
    );
    return;
  }
  const full = args.includes("--full");
  const reuse = !full && args.includes("--indexed-counts");
  const paths = args.filter((a) => a !== "--full" && a !== "--indexed-counts");
  if (paths.length > 2 || paths.some((a) => a.startsWith("--")))
    throw new Error("Invalid arguments. See --help.");
  const dir = resolve(paths[0] ?? "/mnt/ssd/receita-2023-06");
  const directory = resolve(paths[1] ?? defaultSnapshot(dir));
  const db = await openSnapshot(directory, Object.keys(layouts));
  try {
    // discover checks every table name against layouts.
    const jobs = discover(dir) as Member[];
    db.run("PRAGMA busy_timeout=5000");
    db.run("BEGIN"); // One consistent snapshot for checkpoints, counts and values.
    const checkpoints = db
      .query<Checkpoint, []>("SELECT * FROM _cnpj_import")
      .all();
    const key = (archive: string, id: number) => JSON.stringify([archive, id]);
    const ledger = new Map(checkpoints.map((c) => [key(c.archive, c.id), c]));
    for (const j of jobs) {
      const c = ledger.get(key(j.archive, j.id));
      if (!c || c.member !== j.member || c.size !== j.size || c.crc !== j.crc)
        throw new Error(
          `ZIP directory and import manifest differ: ${j.archive}/${j.member}`,
        );
      if (
        c.done !== 1 ||
        c.offset !== j.size ||
        !Number.isSafeInteger(c.rows) ||
        c.rows < 0
      )
        throw new Error(
          `Invalid or incomplete checkpoint: ${j.archive}/${j.member}`,
        );
    }
    if (jobs.length !== checkpoints.length)
      throw new Error(
        "Import manifest contains members missing from the ZIP directory",
      );
    const transformation = db
      .query<{ version: number; policy: string; removed: number }, []>(
        "SELECT version,policy,removed FROM _cnpj_transform WHERE version=4",
      )
      .all();
    if (
      transformation.length !== 1 ||
      transformation[0].version !== 4 ||
      transformation[0].policy !==
        "socios: masks to center integer; CPF + 10^12; CNPJ + 10^14; dates: YYYYMMDD integer; capital_social: rounded to nearest integer; empresas: keep max nonempty non-key fields; break ties by earliest source rowid"
    )
      throw new Error("Missing or unknown CNPJ transformation record");
    if (!db.query("SELECT 1 FROM _cnpj_transform WHERE version=8").get())
      throw new Error("Missing v8 storage transformation");
    const establishments = db
      .query<{ removed: number }, []>(
        "SELECT removed FROM _cnpj_transform WHERE version=5",
      )
      .get();
    if (!establishments)
      throw new Error("Missing estabelecimentos transformation");
    const audit = db
      .query<{ n: number; invalid: number }, []>(
        `
      SELECT count(*) n, count(*) FILTER (WHERE e.cnpj_basico IS NULL OR
        r.kept_rowid < 1 OR r.source_rowid <= r.kept_rowid OR
        r.source_rowid > (SELECT sum(rows) FROM _cnpj_import WHERE archive LIKE 'Estabelecimentos%')
      ) invalid
      FROM _cnpj_estabelecimentos_removed r
      LEFT JOIN estabelecimentos.estabelecimentos e USING (cnpj_basico,cnpj_ordem,cnpj_dv)
    `,
      )
      .get()!;
    if (audit.n !== establishments.removed || audit.invalid)
      throw new Error("Invalid estabelecimentos removal audit");
    const removedRows = db
      .query<
        {
          table_name: string;
          source_rowid: number;
          cnpj_basico: string;
          score: number;
          kept_rowid: number;
          kept_score: number;
        },
        []
      >(
        "SELECT table_name,source_rowid,cnpj_basico,score,kept_rowid,kept_score FROM _cnpj_removed ORDER BY table_name,source_rowid",
      )
      .all();
    const companyRows = checkpoints
      .filter((c) => /^empresas/i.test(c.archive))
      .reduce((n, c) => n + c.rows, 0);
    const removedIds = new Set(removedRows.map((r) => r.source_rowid));
    const keptRoots = new Map<number, string>();
    const score = layouts.empresas
      .split(" ")
      .slice(1)
      .map((column) => `(${column} IS NOT NULL AND trim(${column})<>'')`)
      .join("+");
    const lookup = db.query<{ score: number }, [number | string]>(
      `SELECT ${score} AS score FROM empresas.empresas WHERE cnpj_basico=?`,
    );
    if (removedRows.length !== transformation[0].removed)
      throw new Error("Invalid duplicate removal count");
    for (const row of removedRows) {
      // The ledger keeps normalized roots as text. Bind numeric roots as
      // integers because the final primary key has no SQLite affinity.
      const root = /^\d+$/.test(row.cnpj_basico)
        ? Number(row.cnpj_basico)
        : row.cnpj_basico;
      if (
        row.table_name !== "empresas" ||
        row.source_rowid < 1 ||
        row.source_rowid > companyRows ||
        row.kept_rowid < 1 ||
        row.kept_rowid > companyRows ||
        removedIds.has(row.kept_rowid) ||
        (keptRoots.has(row.kept_rowid) &&
          keptRoots.get(row.kept_rowid) !== row.cnpj_basico) ||
        row.score < 0 ||
        row.kept_score < row.score ||
        (row.kept_score === row.score && row.kept_rowid > row.source_rowid) ||
        lookup.get(root)?.score !== row.kept_score
      )
        throw new Error("Invalid duplicate removal audit");
      keptRoots.set(row.kept_rowid, row.cnpj_basico);
    }
    const removedByTable = new Map<Table, Map<number, RemovedRow>>();
    for (const row of removedRows) {
      const table = row.table_name as Table;
      const ids = removedByTable.get(table) ?? new Map<number, RemovedRow>();
      ids.set(row.source_rowid, row);
      removedByTable.set(table, ids);
    }
    let total = 0,
      compared = 0;
    for (const table of Object.keys(layouts) as Table[]) {
      const schema = db
        .query<{ name: string; type: string }, []>(
          `PRAGMA table_info(${table})`,
        )
        .all();
      if (
        schema.map((c) => c.name).join(" ") !== layouts[table] ||
        schema.some((c) => c.type !== "")
      )
        throw new Error(`Schema mismatch: ${table}`);
      if (
        (table === "empresas" || table === "simples") &&
        (!db
          .query(
            "SELECT 1 FROM pragma_table_list WHERE schema=?1 AND name=?1 AND wr=1",
          )
          .get(table) ||
          !db
            .query(
              "SELECT 1 FROM pragma_table_info(?1,?1) WHERE name='cnpj_basico' AND pk=1",
            )
            .get(table))
      )
        throw new Error(`Missing primary key: ${table}`);
      let expected = 0,
        samples = 0;
      // CSV positions still determine the audit rowids for companies.
      // Keyed tables are looked up using their normalized keys.
      for (const j of jobs.filter((j) => j.table === table)) {
        const c = ledger.get(key(j.archive, j.id))!;
        samples += await compareRows(
          db,
          j,
          expected + 1,
          c.rows,
          full || j.size <= 1024 * 1024,
          removedByTable.get(table) ?? new Map(),
          keptRoots,
        );
        expected += c.rows;
      }
      const cached = reuse
        ? await indexedRowCount(snapshotFile(directory, table), table)
        : undefined;
      const actual =
        cached ??
        db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()!
          .n;
      const expectedRetained =
        expected -
        (table === "estabelecimentos"
          ? establishments.removed
          : (removedByTable.get(table)?.size ?? 0));
      if (actual !== expectedRetained)
        throw new Error(
          `${table}: counted ${actual} SQLite rows, expected ${expectedRetained} after transformations`,
        );
      console.log(
        `${table}: ${actual.toLocaleString()} rows counted${cached === undefined ? "" : " via hash index"} (${expected.toLocaleString()} source), ${samples.toLocaleString()} rows compared`,
      );
      total += actual;
      compared += samples;
    }
    console.log(
      `PASS (${full ? "full" : "sampled"}) | ${jobs.length} ZIP members | ${total.toLocaleString()} SQLite rows | ${compared.toLocaleString()} CSV rows compared | ${removedRows.length} duplicate companies removed per transform record | ${(performance.now() / 1000).toFixed(1)}s`,
    );
  } finally {
    db.close();
  }
}

try {
  await main();
} catch (error) {
  console.error("FAIL", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
