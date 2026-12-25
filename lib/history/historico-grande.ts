import { Database, constants } from "bun:sqlite";
import { layouts, numericCnpjPredicate } from "../core/layout.ts";
import { keyFields } from "../core/hash.ts";
import { previousMonth } from "../core/month.ts";
import { readonlyUri } from "../core/snapshot.ts";

export const largeTables = [
  "empresas",
  "simples",
  "socios",
  "estabelecimentos",
] as const;
export type LargeTable = (typeof largeTables)[number];

export function openLargeHistory(path: string, table: LargeTable) {
  const db = new Database(
    path,
    constants.SQLITE_OPEN_CREATE |
      constants.SQLITE_OPEN_READWRITE |
      constants.SQLITE_OPEN_URI,
  );
  const keys = keyFields(table);
  const fields = layouts[table].split(" ");
  const values = fields
    .slice(keys.length)
    .flatMap((f) => [
      `CASE WHEN a.evento<>1 THEN a.${f} END AS ${f}_anterior`,
      `CASE a.evento WHEN 1 THEN a.${f} WHEN 2 THEN b.${f} END AS ${f}_atual`,
    ]);
  db.exec(`
    PRAGMA page_size=16384;
    PRAGMA cache_size=-98304;
    PRAGMA foreign_keys=ON;
    CREATE TABLE competencias (
      anterior TEXT NOT NULL, atual TEXT PRIMARY KEY, tabela TEXT NOT NULL,
      origem TEXT NOT NULL, cobertura TEXT NOT NULL,
      exclusoes INTEGER NOT NULL, inclusoes INTEGER NOT NULL, alteracoes INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE ${table}_historico (
      mes TEXT NOT NULL REFERENCES competencias(atual),
      ${fields.join(", ")}, mudanca_id NOT NULL, evento INTEGER NOT NULL CHECK(evento IN (0,1,2,3)),
      PRIMARY KEY (mes, ${keys.join(", ")}, mudanca_id, evento)
    ) WITHOUT ROWID;
    CREATE VIEW ${table}_modificacoes AS
      SELECT a.mes, ${keys.map((k) => "a." + k).join(", ")}, a.mudanca_id,
        CASE a.evento WHEN 0 THEN 'exclusao' WHEN 1 THEN 'inclusao' ELSE 'alteracao' END AS operacao,
        c.cobertura, ${values.join(", ")}
      FROM ${table}_historico a
      JOIN competencias c ON c.atual=a.mes
      LEFT JOIN ${table}_historico b ON a.evento=2 AND b.evento=3 AND b.mes=a.mes
        AND ${keys.map((k) => "a." + k + "=b." + k).join(" AND ")} AND b.mudanca_id=a.mudanca_id
      WHERE a.evento<>3;
  `);
  return db;
}

export function appendLargeDiff(
  db: Database,
  table: LargeTable,
  month: string,
  path: string,
  source: string,
) {
  const previous = previousMonth(month);
  const coverage =
    table === "estabelecimentos" && [previous, month].includes("2024-12")
      ? "parcial: Estabelecimentos3 ausente em 2024-12"
      : "completa";
  db.query("ATTACH DATABASE ? AS src").run(readonlyUri(path));
  try {
    const periods = db
      .query<{ anterior: string; atual: string }, []>(
        "SELECT anterior,atual FROM src.competencias",
      )
      .all();
    if (
      periods.length !== 1 ||
      periods[0].anterior !== previous ||
      periods[0].atual !== month
    )
      throw new Error("Competências inesperadas em " + path);
    if (
      db
        .query("SELECT 1 FROM src.sqlite_schema WHERE name='diff_progresso'")
        .get() &&
      !db.query("SELECT 1 FROM src.diff_progresso WHERE tabela=?").get(table)
    )
      throw new Error("Diff incompleto: " + table + " " + month);
    // Read each group in source primary key order without materializing the diff in JS.
    const counts = db
      .query<
        {
          exclusoes: number;
          inclusoes: number;
          alteracoes: number;
          invalidos: number;
        },
        []
      >(
        `
      SELECT count(*) FILTER(WHERE inicio=0) exclusoes,
        count(*) FILTER(WHERE inicio=1) inclusoes,
        count(*) FILTER(WHERE inicio=2) alteracoes,
        count(*) FILTER(WHERE NOT ((n=1 AND inicio IN (0,1)) OR (n=2 AND inicio=2 AND fim=3))) invalidos
      FROM (SELECT min(evento) inicio,max(evento) fim,count(*) n FROM src.${table} WHERE ${numericCnpjPredicate(table)}
        GROUP BY ${keyFields(table).join(", ")}, mudanca_id)
    `,
      )
      .get()!;
    if (counts.invalidos) throw new Error("Eventos inconsistentes em " + path);
    db.transaction(() => {
      db.query("INSERT INTO competencias VALUES (?,?,?,?,?,?,?,?)").run(
        previous,
        month,
        table,
        source,
        coverage,
        counts.exclusoes,
        counts.inclusoes,
        counts.alteracoes,
      );
      const result = db
        .query(
          `INSERT INTO ${table}_historico SELECT ?, ${layouts[table].split(" ").join(", ")}, mudanca_id, evento FROM src.${table} WHERE ${numericCnpjPredicate(table)}`,
        )
        .run(month);
      if (
        result.changes !==
        counts.exclusoes + counts.inclusoes + 2 * counts.alteracoes
      )
        throw new Error("Contagem divergente em " + path);
    })();
    return counts;
  } finally {
    db.exec("DETACH DATABASE src");
  }
}
