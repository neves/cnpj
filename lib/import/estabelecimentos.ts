import { phase } from "../core/log.ts";
import type { Database } from "bun:sqlite";
import { comparisonValue, layouts } from "../core/layout.ts";

const fields = layouts.estabelecimentos.split(" ");
const keys = fields.slice(0, 3).join(", ");
const columns = fields.join(", ");
const keyFilter = fields.slice(0, 3).map((field) => `${field}=?`).join(" AND ");
const statusDate = fields.indexOf("data_situacao_cadastral");

type EstablishmentValue = string | number | null;
export type EstablishmentRow = EstablishmentValue[];

export type ArchivedEstablishmentCopy = {
  sourceRowid: number;
  keptRowid: number;
  archivedValues: EstablishmentRow;
  keptValues: EstablishmentRow;
  source: { archive: string; member: string; line: number };
  reference: { release: string; archive: string; member: string; line: number; crc32: string };
};

export function mergeTiedEstablishmentRows(
  baseline: EstablishmentRow,
  sources: EstablishmentRow[],
): EstablishmentRow | undefined {
  const date = sources[0]?.[statusDate];
  if (
    sources.length < 2 ||
    typeof date !== "number" ||
    !Number.isInteger(date) ||
    date <= 0 ||
    baseline.length !== fields.length ||
    sources.some(
      (row) =>
        row.length !== fields.length ||
        row[statusDate] !== date ||
        row.slice(0, 3).some((value, i) => value !== baseline[i]),
    )
  )
    return;

  const merged = [...baseline];
  for (const row of sources) {
    for (let i = 3; i < fields.length; i++) {
      if (row[i] === baseline[i]) continue;
      if (merged[i] !== baseline[i] && merged[i] !== row[i]) return;
      merged[i] = row[i];
    }
  }
  return merged;
}

function mergeStatusTies(db: Database) {
  db.exec(`
    CREATE TABLE _cnpj_estabelecimentos_merged (
      anchor_rowid INTEGER PRIMARY KEY,
      baseline_values TEXT NOT NULL,
      source_rows TEXT NOT NULL,
      merged_values TEXT NOT NULL
    );
  `);
  const conflicts = db.query<{
    cnpj_basico: EstablishmentValue;
    cnpj_ordem: EstablishmentValue;
    cnpj_dv: EstablishmentValue;
  }, []>(`SELECT ${keys} FROM conflicting_estabelecimentos`).all();
  const reference = db.query(`
    SELECT ${fields.map((field) => comparisonValue("estabelecimentos", field, field)).join(", ")}
    FROM baseline_estabelecimentos.estabelecimentos WHERE ${keyFilter}
  `);
  const staged = db.query(`
    SELECT rowid, ${columns} FROM estabelecimentos.estabelecimentos
    WHERE ${keyFilter} ORDER BY rowid
  `);
  const putMerge = db.query("INSERT INTO _cnpj_estabelecimentos_merged VALUES (?,?,?,?)");
  const removeAudit = db.query("DELETE FROM _cnpj_estabelecimentos_removed WHERE source_rowid=?");
  const putRemoval = db.query(`
    INSERT INTO _cnpj_estabelecimentos_removed
      (source_rowid, kept_rowid, ${keys}, approved_conflict, resolution)
    VALUES (?,?,?,?,?,1,'merged_status_tie')
  `);
  const resolve = db.query(`DELETE FROM conflicting_estabelecimentos WHERE ${keyFilter}`);

  for (const conflict of conflicts) {
    const key = [conflict.cnpj_basico, conflict.cnpj_ordem, conflict.cnpj_dv];
    const [baseline] = reference.values(...key) as EstablishmentRow[];
    if (!baseline) continue;
    const sources = (staged.values(...key) as EstablishmentRow[]).map(
      ([rowid, ...values]) => ({ rowid: Number(rowid), values }),
    );
    const merged = mergeTiedEstablishmentRows(
      baseline,
      sources.map(({ values }) => values),
    );
    if (!merged) continue;
    // The anchor keeps the removal count at one fewer row per merge group.
    // The merge audit identifies the actual output and all contributing rows.
    const [anchor, ...rest] = sources;
    putMerge.run(
      anchor.rowid,
      JSON.stringify(baseline),
      JSON.stringify(sources),
      JSON.stringify(merged),
    );
    for (const source of rest) {
      removeAudit.run(source.rowid);
      putRemoval.run(source.rowid, anchor.rowid, ...key);
    }
    resolve.run(...key);
  }
}

function discardArchivedCopies(db: Database, copies: ArchivedEstablishmentCopy[]) {
  const archives = db.query<{
    archive: string;
    member: string;
    rows: number;
    last_rowid: number;
  }, []>(`
    SELECT archive, member, rows, sum(rows) OVER (ORDER BY archive,id) AS last_rowid
    FROM _cnpj_import WHERE archive LIKE 'Estabelecimentos%'
  `).all();
  const conflict = db.query(`SELECT 1 FROM conflicting_estabelecimentos WHERE ${keyFilter}`);
  const projected = fields.map((field) => comparisonValue("estabelecimentos", field, field));
  const staged = db.query(`
    SELECT rowid, ${projected.join(", ")} FROM estabelecimentos.estabelecimentos WHERE ${keyFilter}
  `);
  const normalize = db.query(`
    SELECT ${fields.map((field, i) => comparisonValue("estabelecimentos", field, `?${i + 1}`)).join(", ")}
  `);
  const deleteAudit = db.query(`
    DELETE FROM _cnpj_estabelecimentos_removed WHERE source_rowid IN (?,?)
  `);
  const audit = db.query(`
    INSERT INTO _cnpj_estabelecimentos_removed
      (source_rowid, kept_rowid, ${keys}, approved_conflict, resolution, archive_evidence)
    VALUES (?,?,?,?,?,1,'archived_copy',?)
  `);
  const resolve = db.query(`DELETE FROM conflicting_estabelecimentos WHERE ${keyFilter}`);

  for (const copy of copies) {
    const key = copy.archivedValues.slice(0, 3);
    const archive = archives.find((entry) =>
      copy.sourceRowid > entry.last_rowid - entry.rows && copy.sourceRowid <= entry.last_rowid
    );
    const rows = staged.values(...key);
    if (
      !conflict.get(...key) ||
      rows.length !== 2 ||
      archive?.archive !== copy.source.archive ||
      archive.member !== copy.source.member ||
      copy.sourceRowid - (archive.last_rowid - archive.rows) !== copy.source.line ||
      JSON.stringify(rows.find((row) => row[0] === copy.sourceRowid)?.slice(1)) !==
        JSON.stringify(normalize.values(...copy.archivedValues)[0]) ||
      JSON.stringify(rows.find((row) => row[0] === copy.keptRowid)?.slice(1)) !==
        JSON.stringify(normalize.values(...copy.keptValues)[0])
    )
      throw new Error(`Invalid archive-copy approval for estabelecimento at rowid ${copy.sourceRowid}`);

    deleteAudit.run(copy.sourceRowid, copy.keptRowid);
    audit.run(copy.sourceRowid, copy.keptRowid, ...key, JSON.stringify({
      source: copy.source,
      reference: copy.reference,
    }));
    resolve.run(...key);
  }
}

// The caller owns the transaction. Import order is needed only until the
// duplicate audit is complete. Keep the permanent table in CNPJ order.
export function rebuildEstablishments(
  db: Database,
  separate = false,
  hasBaseline = false,
  preferLatestStatus = false,
  mergeTies = false,
  archivedCopies: ArchivedEstablishmentCopy[] = [],
) {
  const table = "estabelecimentos";
  const audit = phase("table.audit", { table });
  db.exec(`
    CREATE TABLE _cnpj_estabelecimentos_removed (
      source_rowid INTEGER PRIMARY KEY, kept_rowid INTEGER NOT NULL,
      cnpj_basico INTEGER NOT NULL, cnpj_ordem INTEGER NOT NULL, cnpj_dv INTEGER NOT NULL,
      ${
        hasBaseline
          ? `approved_conflict INTEGER NOT NULL DEFAULT 0 CHECK (approved_conflict IN (0,1)),
      resolution TEXT CHECK (
        (approved_conflict=0 AND resolution IS NULL) OR
        (approved_conflict=1 AND resolution IS NOT NULL AND
          resolution IN ('baseline', 'latest_status_date', 'merged_status_tie', 'archived_copy'))
      ),
      archive_evidence TEXT CHECK (
        (resolution IS 'archived_copy' AND archive_evidence IS NOT NULL AND json_valid(archive_evidence)) OR
        (resolution IS NOT 'archived_copy' AND archive_evidence IS NULL)
      ),
      CHECK (source_rowid <> kept_rowid AND (approved_conflict=1 OR source_rowid > kept_rowid))`
          : "CHECK (source_rowid > kept_rowid)"
      }
    );
    CREATE INDEX IF NOT EXISTS estabelecimentos.idx_estabelecimentos_cnpj
      ON estabelecimentos (${keys});
    WITH duplicates AS MATERIALIZED (
      SELECT ${keys}, min(rowid) AS kept_rowid
      FROM estabelecimentos.estabelecimentos
      GROUP BY ${keys} HAVING count(*) > 1
    )
    INSERT INTO _cnpj_estabelecimentos_removed
      (source_rowid, kept_rowid, cnpj_basico, cnpj_ordem, cnpj_dv)
    SELECT e.rowid, d.kept_rowid, d.cnpj_basico, d.cnpj_ordem, d.cnpj_dv
    FROM duplicates d CROSS JOIN estabelecimentos.estabelecimentos e USING (${keys})
    WHERE e.rowid <> d.kept_rowid;
  `);
  const equal = fields
    .map((f) => {
      const a = comparisonValue(table, f, `a.${f}`);
      const b = comparisonValue(table, f, `b.${f}`);
      return `((${a}) IS (${b}) AND typeof(${a}) = typeof(${b}))`;
    })
    .join(" AND ");
  if (hasBaseline) {
    db.exec(`
      -- The keyed tables are untyped. Taking keys from staging lets both
      -- lookups use their indexes without introducing the audit's affinity.
      CREATE TEMP TABLE conflicting_estabelecimentos AS
        SELECT a.cnpj_basico, a.cnpj_ordem, a.cnpj_dv,
          min(r.source_rowid) AS source_rowid, r.kept_rowid
        FROM _cnpj_estabelecimentos_removed r
        CROSS JOIN estabelecimentos.estabelecimentos a ON a.rowid=r.source_rowid
        CROSS JOIN estabelecimentos.estabelecimentos b ON b.rowid=r.kept_rowid
        WHERE NOT (${equal})
        GROUP BY a.cnpj_basico, a.cnpj_ordem, a.cnpj_dv;

      CREATE TEMP TABLE approved_estabelecimentos AS
      WITH compared AS MATERIALIZED (
        SELECT c.cnpj_basico, c.cnpj_ordem, c.cnpj_dv,
          a.rowid AS source_rowid, (${equal}) AS matches_baseline,
          CASE WHEN typeof(a.data_situacao_cadastral)='integer'
            AND a.data_situacao_cadastral>0 THEN a.data_situacao_cadastral END AS status_date
        FROM conflicting_estabelecimentos c
        CROSS JOIN baseline_estabelecimentos.estabelecimentos b USING (${keys})
        CROSS JOIN estabelecimentos.estabelecimentos a USING (${keys})
      ), summary AS (
        SELECT ${keys}, count(*) AS candidates, sum(matches_baseline) AS baseline_matches,
          min(source_rowid) FILTER (WHERE NOT matches_baseline) AS changed_rowid,
          count(status_date) AS dated_candidates, max(status_date) AS latest_status_date
        FROM compared
        GROUP BY ${keys}
      ), winner AS (
        SELECT ${keys}, changed_rowid AS kept_rowid, 'baseline' AS resolution
        FROM summary
        WHERE candidates>1 AND baseline_matches=candidates-1
        ${
          preferLatestStatus
            ? `UNION ALL
        SELECT ${keys}, min(c.source_rowid), 'latest_status_date'
        FROM summary s JOIN compared c USING (${keys})
        WHERE s.baseline_matches=0 AND s.dated_candidates=s.candidates
          AND c.status_date=s.latest_status_date
        GROUP BY ${keys}
        HAVING count(*)=1`
            : ""
        }
      )
      SELECT c.source_rowid, w.kept_rowid, c.cnpj_basico, c.cnpj_ordem, c.cnpj_dv,
        w.resolution
      FROM compared c JOIN winner w USING (${keys})
      WHERE c.source_rowid<>w.kept_rowid;

      DELETE FROM _cnpj_estabelecimentos_removed
      WHERE (${keys}) IN (SELECT ${keys} FROM approved_estabelecimentos);
      INSERT INTO _cnpj_estabelecimentos_removed
        (source_rowid, kept_rowid, ${keys}, approved_conflict, resolution)
      SELECT source_rowid, kept_rowid, ${keys}, 1, resolution FROM approved_estabelecimentos;
      DELETE FROM conflicting_estabelecimentos
      WHERE (${keys}) IN (SELECT ${keys} FROM approved_estabelecimentos);
      DROP TABLE approved_estabelecimentos;
    `);
  }
  if (mergeTies) mergeStatusTies(db);
  if (archivedCopies.length) discardArchivedCopies(db, archivedCopies);
  const conflict = db
    .query(
      hasBaseline
        ? `SELECT source_rowid, kept_rowid, cnpj_basico, cnpj_ordem, cnpj_dv,
            count(*) OVER () AS unresolved_groups
          FROM conflicting_estabelecimentos LIMIT 1`
        : `
    SELECT r.source_rowid, r.kept_rowid, r.cnpj_basico, r.cnpj_ordem, r.cnpj_dv
    FROM _cnpj_estabelecimentos_removed r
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
  if (hasBaseline) db.exec("DROP TABLE conflicting_estabelecimentos");

  const removed = db
    .query<
      { n: number },
      []
    >("SELECT count(*) AS n FROM _cnpj_estabelecimentos_removed")
    .get()!.n;
  audit({ removed });
  // The key index avoids a second sort on small inputs. On disk-sized
  // snapshots fetching each payload by rowid can mean millions of random reads.
  const scalar = (pragma: string) =>
    Number(db.query(`PRAGMA estabelecimentos.${pragma}`).values()[0][0]);
  const bytes = scalar("page_count") * scalar("page_size");
  const indexed = bytes <= 512 * 1024 * 1024;
  const build = phase("table.build", { table, bytes, indexed });
  const output = separate
    ? "final_estabelecimentos.estabelecimentos"
    : "estabelecimentos.estabelecimentos_new";
  const excluded = `SELECT source_rowid FROM _cnpj_estabelecimentos_removed${
    mergeTies ? " UNION ALL SELECT anchor_rowid FROM _cnpj_estabelecimentos_merged" : ""
  }`;
  db.exec(`
    CREATE TABLE ${output} (
      ${columns}, PRIMARY KEY (${keys})
    ) WITHOUT ROWID;
    INSERT INTO ${output}
      SELECT ${fields.join(", ")} FROM estabelecimentos.estabelecimentos ${indexed ? "INDEXED BY idx_estabelecimentos_cnpj" : "NOT INDEXED"}
      ${removed ? `WHERE rowid NOT IN (${excluded})` : ""}
      ORDER BY ${keys};
  `);
  if (mergeTies)
    db.exec(`
      INSERT INTO ${output}
      SELECT ${fields.map((_, i) => `json_extract(merged_values, '$[${i}]')`).join(", ")}
      FROM _cnpj_estabelecimentos_merged;
    `);
  build();
  if (!separate)
    db.exec(`
    DROP TABLE estabelecimentos.estabelecimentos;
    ALTER TABLE estabelecimentos.estabelecimentos_new RENAME TO estabelecimentos;
  `);
  db.query(
    "INSERT INTO _cnpj_transform(version,policy,removed) VALUES (5,?,?)",
  ).run(
    hasBaseline
      ? "estabelecimentos: keep earliest exact copy; keep the only row that differs from the baseline" +
        (preferLatestStatus
          ? "; when every row differs from the baseline, require a unique latest status date"
          : "") + (mergeTies ? "; merge compatible tied changes against the baseline" : "") +
        (archivedCopies.length ? "; discard individually verified archived copies" : "")
      : "estabelecimentos: remove exact copies, keep earliest source rowid, reject conflicting CNPJs",
    removed,
  );
  return removed;
}
