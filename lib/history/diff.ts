import type { Database } from "bun:sqlite";
import { bitmapEvents, hashIndex, keyFields, type HashIndex } from "../core/hash.ts";
import { comparisonValue, layouts, numericCnpjPredicate } from "../core/layout.ts";
import { phase } from "../core/log.ts";
import { readonlyUri } from "../core/snapshot.ts";

type Table = keyof typeof layouts;

function uniqueKeys(
  db: Database,
  schema: string,
  table: Table,
  keys: string[],
) {
  const columns = db
    .query<{ name: string; pk: number; notnull: number }, []>(
      `PRAGMA ${schema}.table_info(${table})`,
    )
    .all();
  const pk = columns.filter((c) => c.pk).sort((a, b) => a.pk - b.pk);
  if (
    pk.length === keys.length &&
    pk.every((c, i) => c.name === keys[i] && c.notnull)
  )
    return true;

  // The imported lookup indexes are not declared UNIQUE. Check the keys
  // before joining so repeated or null keys cannot multiply matches.
  return !db
    .query(
      `
    SELECT 1 FROM ${schema}.${table}
    GROUP BY ${keys.join(", ")}
    HAVING count(*) > 1 OR ${keys.map((k) => k + " IS NULL").join(" OR ")}
    LIMIT 1
  `,
    )
    .get();
}

function createTable(db: Database, table: Table, nullable = false) {
  const keys = keyFields(table).join(", ");
  db.exec(`CREATE TABLE main.${table} (
    ${layouts[table].split(" ").join(", ")},
    mudanca_id NOT NULL, evento NOT NULL CHECK(evento IN (0,1,2,3)),
    PRIMARY KEY (${keys}, mudanca_id, evento)
  ) ${nullable ? "" : "WITHOUT ROWID"}`);
}

export function createDiffSchema(
  db: Database,
  tables: Table[] = Object.keys(layouts) as Table[],
) {
  const summary: string[] = [];
  const operation =
    "CASE a.evento WHEN 0 THEN 'exclusao' WHEN 1 THEN 'inclusao' ELSE 'alteracao' END";
  for (const table of tables) {
    createTable(db, table);
    summary.push(`SELECT '${table}' tabela, ${operation} operacao, count(*) quantidade
      FROM ${table} a WHERE a.evento<>3 GROUP BY a.evento`);
  }
  db.exec(`CREATE VIEW resumo AS ${summary.join(" UNION ALL ")}`);
}

// mudanca_id is scoped to the source key. Unique keys need only one pair.
function joinChanges(
  table: Table,
  fields: string[],
  keys: string[],
  mode: "all" | "filtered" | "classified" = "all",
) {
  const filtered = mode !== "all";
  // A NULL lookup key skips SQLite's B-tree seek on the absent side.
  const on = (side: "a" | "b") =>
    mode === "classified"
      ? `${side}.cnpj_basico=CASE WHEN c.evento<>${side === "a" ? 1 : 0} THEN c.cnpj_basico END`
      : keys.map((k) => `${side}.${k}=c.${k}`).join(" AND ");
  const source = filtered
    ? `temp.changed c
    LEFT JOIN anterior.${table} a ON ${on("a")}
    LEFT JOIN atual.${table} b ON ${on("b")}`
    : `anterior.${table} a FULL JOIN atual.${table} b USING (${keys})`;
  const changed = fields
    .slice(keys.length)
    .map((field) => {
      const before = comparisonValue(table, field, `a.${field}`);
      const after = comparisonValue(table, field, `b.${field}`);
      return `${before} IS NOT ${after}`;
    })
    .join(" OR ");
  return `INSERT INTO main.${table}
    SELECT ${fields.map((f) => `CASE side WHEN 0 THEN a.${f} ELSE b.${f} END`)},
      1, CASE WHEN a.${keys[0]} IS NULL THEN 1 WHEN b.${keys[0]} IS NULL THEN 0 ELSE 2+side END
    FROM ${source} CROSS JOIN (SELECT 0 side UNION ALL SELECT 1)
    WHERE (CASE side WHEN 0 THEN a.${keys[0]} ELSE b.${keys[0]} END) IS NOT NULL
    AND CASE side WHEN 0 THEN (${numericCnpjPredicate(table, "a")}) ELSE (${numericCnpjPredicate(table, "b")}) END
    ${filtered ? "" : `AND (a.${keys[0]} IS NULL OR b.${keys[0]} IS NULL OR ${changed})`}`;
}

function multisetChanges(
  table: Table,
  fields: string[],
  keys: string[],
  filtered = false,
) {
  const source = (side: string) =>
    filtered
      ? `temp.changed CROSS JOIN ${side}.${table} AS snapshot USING (${keys.join(", ")})`
      : `${side}.${table} AS snapshot NOT INDEXED`;
  const columns = fields.join(", ");
  const projected = fields
    .map((field) => `${comparisonValue(table, field, field)} AS ${field}`)
    .join(", ");
  // Only pair unambiguous residuals. Partners have no stable individual key.
  const pair =
    table === "socios"
      ? "0"
      : `sum(abs(n)) OVER grupo = 2 AND sum(n) OVER grupo = 0`;
  return `
    WITH RECURSIVE dados AS (
      SELECT ${projected}, -1 AS sinal FROM ${source("anterior")} WHERE ${numericCnpjPredicate(table, "snapshot")}
      UNION ALL
      SELECT ${projected}, 1 FROM ${source("atual")} WHERE ${numericCnpjPredicate(table, "snapshot")}
    ), saldos AS (
      SELECT ${columns}, sum(sinal) AS n
      FROM dados GROUP BY ${columns} HAVING sum(sinal) <> 0
    ), restantes AS (
      SELECT *, ${pair} AS par FROM saldos WINDOW grupo AS (PARTITION BY ${keys})
    ), copias AS (
      SELECT *, abs(n) AS faltam FROM restantes
      UNION ALL
      SELECT ${columns}, n, par, faltam-1 FROM copias WHERE faltam>1
    )
    INSERT INTO main.${table}
    SELECT ${columns}, CASE WHEN par THEN 1 ELSE row_number() OVER () END,
      2*par + (n>0)
    FROM copias
  `;
}

// Only the compact indexes participate in the full scans. Materializing the
// candidate keys first prevents SQLite from fetching unchanged source rows.
function indexedChanges(
  db: Database,
  table: Table,
  fields: string[],
  keys: string[],
  [previous, current]: [HashIndex, HashIndex],
) {
  // The two cache paths can be replaced while the second index is built.
  // Check the actual attached files inside the comparison transaction.
  for (const [schema, index] of [
    ["hash_old", previous],
    ["hash_new", current],
  ] as const) {
    if (
      !db
        .query(`SELECT 1 FROM ${schema}.metadata WHERE signature=?`)
        .get(index.signature)
    )
      throw new Error("Hash index changed before comparison: " + index.path);
  }
  const key = keys.join(", ");
  const classified =
    table === "empresas" && previous.bitmap && current.bitmap
      ? ([previous.bitmap, current.bitmap] as const)
      : undefined;
  db.exec(
    `CREATE TEMP TABLE changed (${key}, ${classified ? "evento DEFAULT 2," : ""} PRIMARY KEY (${key})) WITHOUT ROWID`,
  );
  const partners = table === "socios";
  // Each index is already ordered by a unique prefix of these columns.
  // ORDER BY lets SQLite merge both scans without sorting or probing per row.
  const columns = `${key}, row_hash${partners ? ", copies" : ""}`;
  const difference = (from: string, against: string) => `
      SELECT ${key} FROM (
        SELECT ${columns} FROM ${from}.${table}
        EXCEPT
        SELECT ${columns} FROM ${against}.${table}
        ORDER BY ${columns}
      )`;
  if (classified) {
    bitmapEvents(db, ...classified);
    // EXCEPT also emits deletions, already classified by the bitmap.
    db.exec(
      `INSERT OR IGNORE INTO temp.changed (cnpj_basico) ${difference("hash_old", "hash_new")}`,
    );
  } else {
    // Updated rows appear in both directions. Multiple partners can also
    // contribute the same root, which only needs to be looked up once.
    db.exec(`
      INSERT OR IGNORE INTO temp.changed
      ${difference("hash_old", "hash_new")}
      UNION ALL
      ${difference("hash_new", "hash_old")}
    `);
  }
  db.exec(
    partners
      ? multisetChanges(table, fields, keys, true)
      : joinChanges(
          table,
          fields,
          keys,
          classified ? "classified" : "filtered",
        ),
  );
  db.exec("DROP TABLE temp.changed");
}

export function compareTable(
  db: Database,
  table: Table,
  previousCount: number,
  currentCount: number,
  indexes?: [HashIndex, HashIndex],
) {
  const fields = layouts[table].split(" ");
  const keys = keyFields(table);
  if (indexes) return indexedChanges(db, table, fields, keys, indexes);
  const counts = db
    .query<{ anterior: number; atual: number }, []>(
      `
    SELECT (SELECT count(*) FROM anterior.${table}) AS anterior,
           (SELECT count(*) FROM atual.${table}) AS atual
  `,
    )
    .get()!;
  if (counts.anterior !== previousCount || counts.atual !== currentCount)
    throw new Error("Contagem diverge do manifesto: " + table);

  const unique =
    table !== "socios" &&
    uniqueKeys(db, "anterior", table, keys) &&
    uniqueKeys(db, "atual", table, keys);
  // Legacy snapshots can contain NULL keys. Only those tables need the
  // nullable composite key supported by ordinary rowid tables.
  if (
    !unique &&
    ["anterior", "atual"].some((schema) =>
      db
        .query(
          `SELECT 1 FROM ${schema}.${table} WHERE ${keys.map((k) => k + " IS NULL").join(" OR ")} LIMIT 1`,
        )
        .get(),
    )
  ) {
    db.exec(`DROP TABLE main.${table}`);
    createTable(db, table, true);
  }
  db.exec(
    unique
      ? joinChanges(table, fields, keys)
      : multisetChanges(table, fields, keys),
  );
}

export async function compareTableFiles(
  out: Database,
  table: Table,
  oldPath: string,
  newPath: string,
  oldCount: number,
  newCount: number,
  checkpoint?: { done: () => unknown; record: () => void },
) {
  const started = performance.now();
  const before = await hashIndex(oldPath, table, oldCount);
  const after = before && (await hashIndex(newPath, table, newCount));
  const indexes: [HashIndex, HashIndex] | undefined =
    before && after ? [before, after] : undefined;
  const ready = performance.now();
  const method = !indexes
    ? "comparação exata"
    : indexes[0].bitmap && indexes[1].bitmap
      ? "hash + bitmap"
      : "hash";
  const end = phase("diff.compare", { table, method, oldCount, newCount });
  const attach = (path: string, name: string) => {
    out.query(`ATTACH DATABASE ? AS ${name}`).run(readonlyUri(path));
    out.exec(`PRAGMA ${name}.mmap_size=2147418112`);
  };
  attach(oldPath, "anterior");
  attach(newPath, "atual");
  if (indexes) {
    attach(indexes[0].path, "hash_old");
    attach(indexes[1].path, "hash_new");
  }
  out
    .transaction(() => {
      if (checkpoint?.done()) return;
      console.log(`Comparando ${table} (${method})`);
      compareTable(out, table, oldCount, newCount, indexes);
      checkpoint?.record();
    })
    .immediate();
  end({ rows: oldCount + newCount });
  if (indexes) out.exec("DETACH DATABASE hash_old; DETACH DATABASE hash_new");
  out.exec("DETACH DATABASE anterior; DETACH DATABASE atual");
  console.log(
    `${table} | preparação ${((ready - started) / 1000).toFixed(2)}s | comparação ${((performance.now() - ready) / 1000).toFixed(2)}s`,
  );
}
