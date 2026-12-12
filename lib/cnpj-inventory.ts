import type { Database } from "bun:sqlite";
import { layouts } from "./cnpj-layout.ts";
type Table = keyof typeof layouts;

export function archiveTable(archive: string): keyof typeof layouts {
  const table = archive.toLowerCase().replace(/\d*\.zip$/, "");
  if (!Object.hasOwn(layouts, table))
    throw new Error("Unknown archive layout: " + archive);
  return table as keyof typeof layouts;
}

type Entry = {
  archive: string;
  rows: number;
  done: number;
  size: number;
  offset: number;
};
export function inventory(db: Database, schema: "main" | "atual") {
  const archives = new Set<string>();
  const counts = new Map<Table, number>();
  for (const e of db
    .query<Entry, []>(
      `SELECT archive, rows, done, size, offset FROM ${schema}._cnpj_import`,
    )
    .all()) {
    if (
      e.done !== 1 ||
      e.size !== e.offset ||
      !Number.isSafeInteger(e.rows) ||
      e.rows < 0
    )
      throw new Error(`Importação incompleta: ${schema} / ${e.archive}`);
    const table = archiveTable(e.archive);
    archives.add(e.archive.toLowerCase());
    counts.set(table, (counts.get(table) ?? 0) + e.rows);
  }
  const hasTransform = db
    .query<{ n: number }, []>(
      `SELECT count(*) AS n FROM ${schema}.sqlite_schema WHERE type='table' AND name='_cnpj_transform'`,
    )
    .get()!.n;
  const transformed = hasTransform
    ? db
        .query<{ removed: number }, []>(
          `SELECT removed FROM ${schema}._cnpj_transform WHERE version=4`,
        )
        .get()
    : null;
  if (
    hasTransform &&
    (!transformed ||
      !db
        .query(`SELECT 1 FROM ${schema}._cnpj_transform WHERE version=6`)
        .get())
  )
    throw new Error(
      `Snapshot ${schema} needs transform v6; run mise-tasks/transform-cnpj.ts first`,
    );
  if (transformed) {
    counts.set("empresas", (counts.get("empresas") ?? 0) - transformed.removed);
    const audit = db
      .query<{ removed: number }, []>(
        `SELECT removed FROM ${schema}._cnpj_transform WHERE version=5`,
      )
      .get();
    if (audit)
      counts.set(
        "estabelecimentos",
        (counts.get("estabelecimentos") ?? 0) - audit.removed,
      );
  }
  if (!archives.size) throw new Error("Manifesto vazio: " + schema);
  return { archives, counts };
}
