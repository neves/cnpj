import { timed } from "../core/log.ts";
import { rebuildEstablishments, type ArchivedEstablishmentCopy } from "./estabelecimentos.ts";
import { Database } from "bun:sqlite";
import { existsSync, renameSync } from "node:fs";
import {
  compactSnapshot,
  manifest,
  openSnapshot,
  readonlyUri,
  snapshotFile,
} from "../core/snapshot.ts";

import { cnpjTables, layouts, numericCnpjPredicate, storageValues } from "../core/layout.ts";

const valueTransformVersion = 4;
const scoreFields = layouts.empresas.split(" ").slice(1);
const transformPolicy =
  "socios: masks to center integer; CPF + 10^12; CNPJ + 10^14; dates: YYYYMMDD integer; capital_social: rounded to nearest integer; empresas: keep max nonempty non-key fields; break ties by earliest source rowid";

function identifier(value: string) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value))
    throw new Error("Invalid SQL identifier: " + value);
  return `"${value}"`;
}

// Keep source rowids for the audit ledger. An existing v5 establishment
// table is already ordered by its primary key and has no rowid.
function convertTables(
  db: Database,
  phase: "staging" | "final",
  keyedEstablishments = false,
) {
  let converted = 0;
  for (const table of Object.keys(layouts) as (keyof typeof layouts)[]) {
    const actual = db
      .query<
        { name: string; type: string },
        []
      >(`PRAGMA ${table}.table_info(${table})`)
      .all();
    if (actual.map((c) => c.name).join(" ") !== layouts[table])
      throw new Error("Unexpected columns: " + table);
    const typed = actual.some((c) => c.type);
    // Company rowids must survive until the duplicate audit is complete.
    const company = table === "empresas" && phase === "final";
    const byRoot = table === "simples" || company;
    if (
      !typed &&
      (!byRoot ||
        db
          .query(
            "SELECT 1 FROM pragma_table_list WHERE schema=?1 AND name=?1 AND wr=1",
          )
          .get(table))
    )
      continue;
    const pk = byRoot
      ? "cnpj_basico"
      : keyedEstablishments && table === "estabelecimentos"
        ? "cnpj_basico,cnpj_ordem,cnpj_dv"
        : "";
    const constraint = pk ? `, PRIMARY KEY(${pk})` : "";
    const check = company ? ", CHECK(cnpj_basico <> '')" : "";
    const scan = company ? "ORDER BY cnpj_basico" : "NOT INDEXED";
    const columns = layouts[table].split(" ").join(", ");
    const rowid = pk ? "" : "rowid, ";
    db.exec(`
      CREATE TABLE ${table}.converted (${columns}${constraint}${check})${pk ? " WITHOUT ROWID" : ""};
      INSERT INTO ${table}.converted (${rowid}${columns})
        SELECT ${rowid}${typed ? storageValues(table) : columns} FROM ${table}.${table} ${scan};
      DROP TABLE ${table}.${table};
      ALTER TABLE ${table}.converted RENAME TO ${table};
    `);
    converted++;
  }
  return converted;
}

export function transformSnapshot(db: Database) {
  return transformInPlace(db, transformValues(db));
}

function transformInPlace(
  db: Database,
  result: ReturnType<typeof transformValues>,
) {
  const marker = db
    .query<
      { removed: number },
      []
    >("SELECT removed FROM _cnpj_transform WHERE version=5")
    .get();
  if (marker && db.query("SELECT 1 FROM _cnpj_transform WHERE version=8").get())
    return { ...result, establishmentsRemoved: marker.removed };

  // SQLite uses the main pager cache limit to size external sort runs.
  // Larger runs reduce the number of merge passes for a full monthly load.
  const previous = db
    .query<{ cache_size: number }, []>("PRAGMA main.cache_size")
    .get()!.cache_size;
  try {
    db.run("PRAGMA main.cache_size=-131072");
    const establishmentsRemoved = db
      .transaction(() => {
        result.converted += convertTables(db, "final", !!marker);
        const removed = marker?.removed ?? rebuildEstablishments(db);
        finishIndexes(db);
        markCompanies(db);
        return removed;
      })
      .immediate();
    return { ...result, establishmentsRemoved };
  } finally {
    db.run(`PRAGMA main.cache_size=${previous}`);
  }
}

function transformValues(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _cnpj_transform (
      version INTEGER PRIMARY KEY,
      policy TEXT NOT NULL,
      removed INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS _cnpj_removed (
      table_name TEXT NOT NULL,
      source_rowid INTEGER NOT NULL,
      cnpj_basico TEXT NOT NULL,
      score INTEGER NOT NULL,
      kept_rowid INTEGER NOT NULL,
      kept_score INTEGER NOT NULL,
      PRIMARY KEY(table_name, source_rowid)
    );
  `);
  // ZIP checkpoints count source rows. Record exclusions separately so raw
  // positions remain usable for validation and duplicate audits on restart.
  db.transaction(() => {
    if (db.query("SELECT 1 FROM main.sqlite_schema WHERE name='_cnpj_numeric_excluded'").get()) return;
    db.exec("CREATE TABLE _cnpj_numeric_excluded (table_name TEXT PRIMARY KEY, rows INTEGER NOT NULL)");
    const save = db.query("INSERT INTO _cnpj_numeric_excluded VALUES (?,?)");
    for (const table of cnpjTables) {
      const { changes } = db.run(`DELETE FROM ${table}.${table} WHERE NOT (${numericCnpjPredicate(table)})`);
      save.run(table, changes);
    }
  }).immediate();
  const marker = db
    .query<
      { version: number; removed: number },
      [number]
    >("SELECT version,removed FROM _cnpj_transform WHERE version=?")
    .get(valueTransformVersion);
  if (marker) return { converted: 0, removed: marker.removed };
  const previousMarker = db
    .query<
      { version: number; removed: number },
      []
    >("SELECT version,removed FROM _cnpj_transform WHERE version < 4 ORDER BY version DESC LIMIT 1")
    .get();

  let converted = 0;
  let removed = 0;
  db.transaction(() => {
    converted = convertTables(db, "staging");
    const score = scoreFields
      .map(
        (column) =>
          `(${identifier(column)} IS NOT NULL AND trim(${identifier(column)})<>'')`,
      )
      .join(" + ");
    const removedBefore = db
      .query<
        { n: number },
        []
      >("SELECT count(*) AS n FROM _cnpj_removed WHERE table_name='empresas'")
      .get()!.n;
    if (!previousMarker && removedBefore)
      throw new Error(
        "Deduplication audit already exists without its transform marker",
      );
    if (previousMarker) {
      removed = previousMarker.removed;
    } else {
      db.exec(`
      CREATE INDEX IF NOT EXISTS empresas.idx_empresas_cnpj_basico
        ON empresas(cnpj_basico);
      `);
      if (
        db
          .query(
            "SELECT 1 FROM empresas.empresas WHERE cnpj_basico IS NULL OR cnpj_basico='' LIMIT 1",
          )
          .get()
      )
        throw new Error("Missing empresas.cnpj_basico in staging");
      db.exec(`
      WITH duplicates AS MATERIALIZED (
        SELECT cnpj_basico FROM empresas.empresas
        WHERE cnpj_basico IS NOT NULL AND cnpj_basico<>''
        GROUP BY cnpj_basico HAVING count(*) > 1
      ), scored AS (
        SELECT e.rowid AS source_rowid, e.cnpj_basico, ${score} AS score
        FROM duplicates CROSS JOIN empresas.empresas e USING (cnpj_basico)
      ), ranked AS (
        SELECT source_rowid, cnpj_basico, score,
          first_value(source_rowid) OVER priority AS kept_rowid,
          first_value(score) OVER priority AS kept_score
        FROM scored
        WINDOW priority AS (PARTITION BY cnpj_basico ORDER BY score DESC, source_rowid)
      )
      INSERT INTO _cnpj_removed(table_name,source_rowid,cnpj_basico,score,kept_rowid,kept_score)
      SELECT 'empresas', source_rowid, CAST(cnpj_basico AS TEXT), score, kept_rowid, kept_score
      FROM ranked WHERE source_rowid <> kept_rowid;
      `);
      removed = db
        .query<
          { n: number },
          []
        >("SELECT count(*) AS n FROM _cnpj_removed WHERE table_name='empresas'")
        .get()!.n;
      db.exec(`
      DELETE FROM empresas.empresas
      WHERE rowid IN (SELECT source_rowid FROM _cnpj_removed WHERE table_name='empresas');
      `);
    }
    db.query(
      "INSERT INTO _cnpj_transform(version,policy,removed) VALUES (?,?,?)",
    ).run(valueTransformVersion, transformPolicy, removed);
  }).immediate();

  return { converted, removed };
}

function finishIndexes(db: Database) {
  timed("index.build", { table: "socios" }, () => db.exec(`
    CREATE INDEX IF NOT EXISTS socios.idx_socios_cnpj_basico ON socios(cnpj_basico);
    INSERT OR IGNORE INTO _cnpj_transform VALUES (6,'Untyped columns with explicit import conversions',0);
    INSERT OR IGNORE INTO _cnpj_transform VALUES (7,'simples: primary key on cnpj_basico without rowid',0);
  `));
}

function markCompanies(db: Database) {
  db.exec(
    "INSERT INTO _cnpj_transform VALUES (8,'empresas: primary key on cnpj_basico without rowid',0)",
  );
}

const keyed = ["empresas", "estabelecimentos"] as const;
const outputFile = (dir: string, table: string) =>
  snapshotFile(dir, `.${table}.final`);

function pending(db: Database) {
  return db
    .query(
      "SELECT 1 FROM main.sqlite_schema WHERE name='_cnpj_publish' AND type='table'",
    )
    .get();
}

// The two renames are individually atomic. Keep the ready marker until both
// are visible, so a restart can finish a partially published pair.
function publish(directory: string) {
  using ledger = new Database(snapshotFile(directory, manifest), {
    readwrite: true,
  });
  return ledger
    .transaction(() => {
      if (!pending(ledger))
        throw new Error("Missing snapshot publication marker");
      for (const table of keyed) {
        const output = outputFile(directory, table);
        const target = snapshotFile(directory, table);
        const ready = existsSync(output);
        {
          using db = new Database(ready ? output : target, { readonly: true });
          if (
            !db
              .query(
                "SELECT 1 FROM pragma_table_list WHERE schema='main' AND name=? AND wr=1",
              )
              .get(table)
          )
            throw new Error("Missing finalized table: " + table);
        }
        if (ready) renameSync(output, target);
      }
      markCompanies(ledger);
      const { removed } = ledger
        .query<{ removed: number }, []>("SELECT removed FROM _cnpj_publish")
        .get()!;
      ledger.exec("DROP TABLE _cnpj_publish");
      return removed;
    })
    .immediate();
}

// A full snapshot already occupies all ten attachment slots. Reopen only the
// three inputs needed for the final pass, leaving room for two fresh outputs.
async function buildFiles(
  directory: string,
  baseline: string | undefined,
  preferLatestStatus: boolean,
  mergeTies: boolean,
  archivedCopies: ArchivedEstablishmentCopy[],
) {
  using db = await openSnapshot(directory, [...keyed, "socios"], true);
  db.exec("PRAGMA main.cache_size=-131072; PRAGMA synchronous=FULL");
  for (const table of keyed) {
    db.query(`ATTACH ? AS final_${table}`).run(outputFile(directory, table));
    db.exec(`PRAGMA final_${table}.page_size=16384`);
  }
  if (baseline)
    db.query("ATTACH ? AS baseline_estabelecimentos").run(readonlyUri(baseline));
  return db
    .transaction(() => {
      console.log("Building empresas.sqlite");
      const columns = layouts.empresas.split(" ").join(", ");
      timed("table.build", { table: "empresas" }, () => db.exec(`
      CREATE TABLE final_empresas.empresas (
        ${columns}, PRIMARY KEY(cnpj_basico), CHECK(cnpj_basico <> '')
      ) WITHOUT ROWID;
      INSERT INTO final_empresas.empresas
        SELECT ${columns} FROM empresas.empresas ORDER BY cnpj_basico;
    `));
      console.log("Building estabelecimentos.sqlite");
      rebuildEstablishments(db, true, !!baseline, preferLatestStatus, mergeTies, archivedCopies);
      finishIndexes(db);
      db.exec(
        "CREATE TABLE _cnpj_publish AS SELECT removed FROM _cnpj_transform WHERE version=5",
      );
    })
    .immediate();
}

export async function transformFiles(
  directory: string,
  baseline?: string,
  preferLatestStatus = false,
  mergeTies = false,
  archivedCopies: ArchivedEstablishmentCopy[] = [],
) {
  if ((preferLatestStatus || mergeTies || archivedCopies.length) && !baseline)
    throw new Error("Establishment conflict rules require a baseline");
  const tables = Object.keys(layouts);
  let result: ReturnType<typeof transformValues>;
  let migrated: ReturnType<typeof transformSnapshot> | undefined;
  let resume: boolean;
  {
    using db = await openSnapshot(directory, tables, true);
    db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL");
    if (db.query("SELECT 1 FROM _cnpj_import WHERE done<>1 LIMIT 1").get())
      throw new Error("Cannot transform an incomplete CNPJ import");
    result = timed("table.normalize", { table: "empresas" }, () => transformValues(db));
    resume = !!pending(db);
    if (
      !resume &&
      (db.query("SELECT 1 FROM _cnpj_transform WHERE version=5").get() ||
        db
          .query(
            `
          SELECT 1 FROM pragma_table_list t
          WHERE t.schema NOT IN ('main','temp') AND t.name=t.schema
            AND ((t.name='simples' AND t.wr=0) OR EXISTS (
              SELECT 1 FROM pragma_table_info(t.name,t.schema) WHERE type<>''
            ))
          LIMIT 1
        `,
          )
          .get())
    ) {
      // Legacy snapshots may already have keyed establishments or still
      // require type conversions skipped by the v4 import checkpoint.
      const current = db
        .query("SELECT 1 FROM _cnpj_transform WHERE version=8")
        .get();
      if (
        baseline &&
        !db.query("SELECT 1 FROM _cnpj_transform WHERE version=5").get()
      )
        throw new Error(
          "The establishment baseline requires a staging snapshot with normalized columns",
        );
      migrated = transformInPlace(db, result);
      if (current) return migrated;
    }
  }
  if (migrated) {
    compactSnapshot(directory, tables);
    return migrated;
  }
  if (!resume) await buildFiles(directory, baseline, preferLatestStatus, mergeTies, archivedCopies);
  const establishmentsRemoved = timed("snapshot.publish", {}, () => publish(directory));
  return { ...result, converted: result.converted + 1, establishmentsRemoved };
}
