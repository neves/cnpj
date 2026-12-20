import { Database, constants } from "bun:sqlite";
import { compareTable, createDiffSchema } from "./cnpj-diff.ts";
import { previousMonth } from "./cnpj-month.ts";
import { readonlyUri } from "./cnpj-snapshot.ts";

export const historyTables = [
  "paises",
  "municipios",
  "cnaes",
  "motivos",
  "naturezas",
  "qualificacoes",
] as const;
type HistoryTable = (typeof historyTables)[number];

export function createHistory(db: Database) {
  db.exec(`
    CREATE TABLE competencias (
      anterior TEXT NOT NULL, atual TEXT NOT NULL, tabela TEXT NOT NULL, origem TEXT NOT NULL,
      PRIMARY KEY (atual, tabela)
    ) WITHOUT ROWID;
  `);
  for (const table of historyTables)
    db.exec(`
    CREATE TABLE ${table}_historico (
      mes TEXT NOT NULL,
      codigo, descricao, mudanca_id NOT NULL,
      evento INTEGER NOT NULL CHECK(evento IN (0,1,2,3)),
      tabela TEXT GENERATED ALWAYS AS ('${table}') VIRTUAL,
      FOREIGN KEY (mes,tabela) REFERENCES competencias(atual,tabela),
      PRIMARY KEY (mes, codigo, mudanca_id, evento)
    ) WITHOUT ROWID;
    CREATE VIEW ${table}_modificacoes AS
      SELECT mes, codigo, mudanca_id,
        CASE min(evento) WHEN 0 THEN 'exclusao' WHEN 1 THEN 'inclusao' ELSE 'alteracao' END AS operacao,
        max(descricao) FILTER (WHERE evento IN (0,2)) AS descricao_anterior,
        max(descricao) FILTER (WHERE evento IN (1,3)) AS descricao_atual
      FROM ${table}_historico GROUP BY mes, codigo, mudanca_id;
  `);
}

export function appendDiff(
  db: Database,
  month: string,
  path: string,
  source: string,
  table: HistoryTable,
) {
  using diff = new Database(path, { readonly: true });
  const periods = diff
    .query<{ anterior: string; atual: string }, []>(
      "SELECT anterior, atual FROM competencias",
    )
    .all();
  const previous = previousMonth(month);
  if (
    periods.length !== 1 ||
    periods[0].anterior !== previous ||
    periods[0].atual !== month
  )
    throw new Error("Competências inesperadas em " + path);

  const rows = diff
    .query<
      {
        codigo: number | string;
        descricao: string | null;
        mudanca_id: number;
        evento: number;
      },
      []
    >(`SELECT codigo, descricao, mudanca_id, evento FROM ${table}`)
    .all();
  db.transaction(() => {
    db.query("INSERT INTO competencias VALUES (?,?,?,?)").run(
      previous,
      month,
      table,
      source,
    );
    const insert = db.query(
      `INSERT INTO ${table}_historico VALUES (?,?,?,?,?)`,
    );
    for (const row of rows)
      insert.run(month, row.codigo, row.descricao, row.mudanca_id, row.evento);
    if (
      db
        .query(
          `SELECT 1 FROM ${table}_historico WHERE mes=?
      GROUP BY codigo, mudanca_id
      HAVING NOT ((count(*)=1 AND min(evento)<2) OR
                  (count(*)=2 AND min(evento)=2 AND max(evento)=3))`,
        )
        .get(month)
    )
      throw new Error("Eventos inconsistentes em " + path);
  })();
}

export function diffSnapshots(
  path: string,
  month: string,
  before: string,
  after: string,
  table: HistoryTable,
) {
  using db = new Database(
    path,
    constants.SQLITE_OPEN_CREATE |
      constants.SQLITE_OPEN_READWRITE |
      constants.SQLITE_OPEN_URI,
  );
  createDiffSchema(db, [table]);
  db.exec("CREATE TABLE competencias (anterior TEXT, atual TEXT)");
  db.query("INSERT INTO competencias VALUES (?,?)").run(
    previousMonth(month),
    month,
  );
  function attach(schema: "anterior" | "atual", file: string) {
    db.query(`ATTACH DATABASE ? AS ${schema}`).run(readonlyUri(file));
    return db
      .query<{ n: number }, []>(`SELECT count(*) n FROM ${schema}.${table}`)
      .get()!.n;
  }
  compareTable(db, table, attach("anterior", before), attach("atual", after));
}
