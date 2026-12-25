import { phase } from "./log.ts";
import { constants, Database } from "bun:sqlite";
import { mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { hashBackend } from "./native.ts";
import { comparisonValue, layouts, logradouroTypes, numericCnpjPredicate } from "./layout.ts";
import { inventory } from "./inventory.ts";
import { readonlyUri, snapshotFile, manifest } from "./snapshot.ts";

type Table = keyof typeof layouts;
const bitmapBytes = 100_000_000 / 8;

export function keyFields(table: Table) {
  return layouts[table]
    .split(" ")
    .slice(0, table === "estabelecimentos" ? 3 : 1);
}

type Metadata = {
  signature: string;
  rows: number;
  bitmap_sha256: string | null;
};
export type HashIndex = {
  path: string;
  signature: string;
  bitmap?: Uint8Array;
};

async function identity(source: string, table: Table) {
  const { version } = await hashBackend();
  const s = await stat(source, { bigint: true });
  return JSON.stringify([
    version,
    "numeric-cnpj-v1",
    table,
    layouts[table],
    source,
    String(s.ino),
    String(s.size),
    String(s.mtimeNs),
    ...(table === "estabelecimentos" ? ["cnae-secundaria-v1", logradouroTypes] : []),
  ]);
}

function readMetadata(path: string) {
  using db = new Database(path, { readonly: true });
  return db.query<Metadata, []>("SELECT * FROM metadata").get();
}

// INSERT ... SELECT counts every input row, including repeated socios.
// A stale or unavailable cache must never substitute for a table count.
export async function indexedRowCount(source: string, table: Table) {
  const path = join(dirname(source), ".diff-index", table + ".sqlite");
  if (!(await Bun.file(path).exists())) return;
  const metadata = readMetadata(path);
  if (metadata && metadata.signature === (await identity(source, table)))
    return metadata.rows;
}

function collectRoots(db: Database, native: boolean) {
  if (native)
    return () =>
      db
        .query<{ bits: Uint8Array | null }, []>("SELECT mark_root() AS bits")
        .get()!.bits;
  let bits: Buffer | null = Buffer.alloc(bitmapBytes);
  db.function("mark_root", (root: unknown) => {
    if (bits) {
      if (
        typeof root === "number" &&
        Number.isInteger(root) &&
        root >= 0 &&
        root < bitmapBytes * 8
      )
        bits[root >> 3] |= 1 << (root & 7);
      else bits = null;
    }
    return 1;
  });
  return () => bits;
}

async function restoreBitmap(path: string) {
  using db = new Database(path, { readonly: true });
  const backend = await hashBackend();
  await backend.install(db);
  const finish = collectRoots(db, backend.native);
  db.query("SELECT count(*) FROM empresas WHERE mark_root(cnpj_basico)").get();
  return finish();
}

// Store only the key and hash in a separate B-tree. This keeps source files
// immutable and avoids reading wide source rows on each monthly comparison.
async function build(
  path: string,
  source: string,
  table: Table,
  signature: string,
  expected: number,
) {
  using db = new Database(
    path,
    constants.SQLITE_OPEN_URI |
      constants.SQLITE_OPEN_READWRITE |
      constants.SQLITE_OPEN_CREATE,
  );
  db.query("ATTACH ? AS src").run(readonlyUri(source));
  db.exec(
    "PRAGMA main.cache_size=-131072; PRAGMA main.page_size=8192; PRAGMA src.mmap_size=2147418112",
  );
  const keys = keyFields(table);
  const payload = layouts[table].split(" ").slice(keys.length)
    .map((field) => comparisonValue(table, field, field)).join(", ");
  const partners = table === "socios";
  const backend = await hashBackend();
  const hash = await backend.install(db);
  const finish = table === "empresas" ? collectRoots(db, backend.native) : null;
  const key = keys.join(", ");
  db.exec(`
    CREATE TABLE metadata(signature TEXT NOT NULL, rows INTEGER NOT NULL, bitmap_sha256 TEXT);
    CREATE TABLE ${table} (
      ${key}, row_hash INTEGER NOT NULL,
      ${partners ? "copies INTEGER NOT NULL," : ""}
      PRIMARY KEY (${key}${partners ? ", row_hash" : ""})
    ) WITHOUT ROWID;
  `);
  // Both encodings preserve types, embedded delimiters and NULL. Hash each
  // occurrence, counting identical partners instead of overwriting them.
  const { changes } = db.run(`
    INSERT INTO main.${table}
    SELECT ${key}, ${hash(payload)}${partners ? ", 1" : ""}
    FROM src.${table} NOT INDEXED WHERE (${numericCnpjPredicate(table)}) AND ${finish ? "mark_root(cnpj_basico)" : "true"}
    ${partners ? "ON CONFLICT DO UPDATE SET copies = copies + 1" : ""}
  `);
  const bits = finish?.() ?? null;
  const digest = bits ? Bun.CryptoHasher.hash("sha256", bits, "hex") : null;
  // Legacy releases may include excluded rows in their published counts.
  const rows = changes === expected ? changes : db.query<{ rows: number }, []>(
    `SELECT count(*) AS rows FROM src.${table}`,
  ).get()!.rows;
  db.query("INSERT INTO metadata VALUES (?,?,?)").run(
    signature,
    rows,
    digest,
  );
  return { signature, rows, bitmap_sha256: digest, bits };
}

async function removeBitmap(source: string) {
  await rm(join(dirname(source), "cnpj.bitmap"), { force: true });
}

export async function hashIndex(
  source: string,
  table: Table,
  expected: number,
): Promise<HashIndex | null> {
  const folder = join(dirname(source), ".diff-index");
  const path = join(folder, table + ".sqlite");
  const signature = await identity(source, table);
  let fresh: Uint8Array | null = null;
  let metadata = (await Bun.file(path).exists()) ? readMetadata(path) : null;
  const cached = metadata?.signature === signature;
  const end = phase("hash.index", { table, cached });
  if (metadata?.signature !== signature) {
    await mkdir(folder, { recursive: true });
    const temp = await mkdtemp(join(folder, ".build-"));
    try {
      console.log("Indexando hashes de " + source);
      const partial = join(temp, "index.sqlite");
      try {
        const built = await build(partial, source, table, signature, expected);
        if (built.rows !== expected)
          throw new Error("Contagem diverge do manifesto: " + table);
        fresh = built.bits;
        metadata = built;
      } catch (error) {
        // Legacy snapshots may have null or non-unique keys. In that case
        // retain the exact multiset comparison rather than dropping rows.
        const code = (error as { code?: string }).code;
        if (
          code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
          code === "SQLITE_CONSTRAINT_NOTNULL"
        ) {
          if (table === "empresas") await removeBitmap(source);
          end({ fallback: true });
          return null;
        }
        throw error;
      }
      if ((await identity(source, table)) !== signature)
        throw new Error("Origem alterada ao indexar: " + source);
      await rename(partial, path);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  if (metadata.rows !== expected)
    throw new Error("Contagem diverge do manifesto: " + table);
  end({ count: metadata.rows, rows: cached ? undefined : metadata.rows });
  if (table === "empresas" && metadata.bitmap_sha256) {
    const target = join(dirname(source), "cnpj.bitmap");
    const file = Bun.file(target);
    if (!fresh && file.size === bitmapBytes) {
      const bits = await file.bytes();
      if (
        Bun.CryptoHasher.hash("sha256", bits, "hex") === metadata.bitmap_sha256
      )
        return { path, signature, bitmap: bits };
    }
    const bits = fresh ?? (await restoreBitmap(path));
    if (
      !bits ||
      Bun.CryptoHasher.hash("sha256", bits, "hex") !== metadata.bitmap_sha256
    )
      throw new Error("Bitmap diverge do índice: " + path);
    // Publish only a verified map. A read-only cache can still use it in memory.
    try {
      const temp = await mkdtemp(join(folder, ".bitmap-"));
      try {
        const partial = join(temp, "cnpj.bitmap");
        await Bun.write(partial, bits);
        await rename(partial, target);
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    } catch (error) {
      if (
        !["EACCES", "EROFS", "EPERM"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw error;
    }
    return { path, signature, bitmap: bits };
  }
  if (table === "empresas") await removeBitmap(source);
  return { path, signature };
}

// Only the symmetric difference needs an explicit event. The remaining
// old-minus-new keys are updates (event 2, followed by event 3).
export function bitmapEvents(
  db: Database,
  previous: Uint8Array,
  current: Uint8Array,
) {
  const insert = db.prepare(
    "INSERT INTO temp.changed SELECT value, ? FROM json_each(?)",
  );
  const roots: number[][] = [[], []];
  function flush(event: number) {
    if (!roots[event].length) return;
    insert.run(event, JSON.stringify(roots[event]));
    roots[event].length = 0;
  }
  try {
    for (let i = 0; i < previous.length; i++) {
      let mask = previous[i] ^ current[i];
      while (mask) {
        const bit = mask & -mask;
        const event = current[i] & bit ? 1 : 0;
        roots[event].push(i * 8 + 31 - Math.clz32(bit));
        if (roots[event].length === 8192) flush(event);
        mask &= mask - 1;
      }
    }
    flush(0);
    flush(1);
  } finally {
    insert.finalize();
  }
}

// Index final, deduplicated values in one bulk statement per table.
// The same validation makes a resumed import skip complete indexes.
export async function prepareHashes(directory: string, skipTable?: Table) {
  using ledger = new Database(snapshotFile(directory, manifest), {
    readonly: true,
  });
  const { counts } = inventory(ledger, "main");
  for (const table of Object.keys(layouts) as Table[]) {
    if (table === skipTable) continue;
    const index = await hashIndex(
      snapshotFile(directory, table),
      table,
      counts.get(table) ?? 0,
    );
    if (!index) {
      using db = new Database(snapshotFile(directory, table), {
        readonly: true,
      });
      const { n } = db
        .query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`)
        .get()!;
      if (n !== (counts.get(table) ?? 0))
        throw new Error("Contagem diverge do manifesto: " + table);
    }
  }
  return counts;
}
