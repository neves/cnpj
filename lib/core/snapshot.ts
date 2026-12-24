import { Database, constants } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const manifest = "_cnpj_import";

export function defaultSnapshot(archives: string) {
  return resolve(
    import.meta.dir,
    "../../data/sqlite",
    basename(archives).replace(/^receita-/, ""),
  );
}

export function snapshotFile(directory: string, table: string) {
  return join(directory, table + ".sqlite");
}

export function readonlyUri(path: string) {
  return pathToFileURL(path).href + "?mode=ro";
}

// The manifest is main. Ten attached data files fit SQLite's default limit.
// Keeping them on one disk-backed connection lets an import commit its rows
// and its checkpoint together under SQLite's rollback journal.
export async function openSnapshot(
  directory: string,
  tables: string[],
  create = false,
) {
  if (create) await mkdir(directory, { recursive: true });
  const flags =
    constants.SQLITE_OPEN_URI |
    (create
      ? constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_CREATE
      : constants.SQLITE_OPEN_READONLY);
  const db = new Database(snapshotFile(directory, manifest), flags);
  try {
    for (const table of tables) {
      const path = snapshotFile(directory, table);
      db.query(`ATTACH DATABASE ? AS "${table}"`).run(
        create ? path : readonlyUri(path),
      );
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Rebuilding keyed tables frees the staging pages. Reclaim them before
// recording file signatures so the freshly built hash indexes stay valid.
export function compactSnapshot(directory: string, tables: string[]) {
  for (const table of tables) {
    using db = new Database(snapshotFile(directory, table), {
      readwrite: true,
    });
    if (
      !db.query<{ freelist_count: number }, []>("PRAGMA freelist_count").get()!
        .freelist_count
    )
      continue;
    console.log(`Vacuuming ${table}`);
    db.exec("VACUUM");
  }
}

export function quickCheck(db: Database, path: string) {
  console.log(`quick_check: ${path}`);
  db.exec("PRAGMA mmap_size=2147418112");
  const results = db
    .query<{ quick_check: string }, []>("PRAGMA quick_check")
    .all();
  if (results.length !== 1 || results[0].quick_check !== "ok")
    throw new Error(
      `SQLite quick_check failed for ${path}: ${results.map((row) => row.quick_check).join(", ")}`,
    );
}
