import type initSqlJs from "sql.js";
import type { Database } from "sql.js";

declare global {
  interface Window {
    initSqlJs: typeof initSqlJs;
  }
}

export type Asset = { id: number; name: string; size: number; url: string };
export type Release = { tag: string; assets: Asset[] };
type GitHubRelease = {
  tag_name: string;
  draft: boolean;
  assets: {
    id: number;
    name: string;
    size: number;
    browser_download_url: string;
  }[];
};

const maxSize = 50_000_000;
let engine: ReturnType<typeof initSqlJs> | undefined;

export async function loadCatalog(signal: AbortSignal): Promise<Release[]> {
  const releases: Release[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/repos/neves/cnpj/releases?per_page=100&page=${page}`,
      { signal },
    );
    if (!response.ok) {
      throw new Error(
        `O catálogo do GitHub está indisponível (HTTP ${response.status}).`,
      );
    }
    const batch = (await response.json()) as GitHubRelease[];
    for (const release of batch) {
      if (release.draft || !/^cnpj-\d{4}-\d{2}$/.test(release.tag_name))
        continue;
      const assets = release.assets
        .filter(
          ({ name, size }) =>
            /\.sqlite(?:\.zst)?$/i.test(name) && size <= maxSize,
        )
        .map(({ id, name, size, browser_download_url }) => ({
          id,
          name,
          size,
          url: browser_download_url,
        }));
      releases.push({ tag: release.tag_name, assets });
    }
    if (batch.length < 100) break;
  }
  return releases.sort((a, b) => b.tag.localeCompare(a.tag));
}

async function readLimited(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxSize) {
        await reader.cancel();
        throw new Error("O arquivo SQLite ultrapassa o limite de 50 MB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function fetchAsset(asset: Asset, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(asset.url, { signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(
      "O navegador não conseguiu acessar o anexo do GitHub. Se o download direto estiver bloqueado por CORS, baixe o arquivo e abra-o aqui.",
    );
  }
  if (!response.ok || !response.body) {
    throw new Error(
      `O GitHub não entregou o arquivo (HTTP ${response.status}).`,
    );
  }
  return response.body;
}

export async function openDatabase(
  asset: Asset,
  file: File | undefined,
  signal: AbortSignal,
) {
  if (file && file.size > maxSize) {
    throw new Error("O arquivo SQLite ultrapassa o limite de 50 MB.");
  }
  const stream = file ? file.stream() : await fetchAsset(asset, signal);
  let bytes = await readLimited(stream);
  if (/\.zst$/i.test(file?.name ?? asset.name)) {
    let decoder: DecompressionStream;
    try {
      decoder = new DecompressionStream("zstd" as CompressionFormat);
    } catch {
      throw new Error(
        "Este navegador não oferece descompressão Zstandard. Extraia o .sqlite e abra-o aqui.",
      );
    }
    bytes = await readLimited(new Blob([bytes]).stream().pipeThrough(decoder));
  }
  const SQL = await (engine ??= window.initSqlJs());
  signal.throwIfAborted();
  const db = new SQL.Database(bytes);
  try {
    db.run("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON");
    db.create_function("cnpj_search_text", (value: string | null) =>
      searchText(value ?? ""),
    );
    const tables =
      db
        .exec(
          `
      SELECT name, type FROM sqlite_schema
      WHERE type IN ('table', 'view') AND name NOT GLOB 'sqlite_*'
      ORDER BY type, name
    `,
        )[0]
        ?.values.map(([name, type]) => ({
          name: String(name),
          type: String(type),
        })) ?? [];
    return { db, tables };
  } catch (error) {
    db.close();
    throw error;
  }
}

function displayValue(value: unknown): string | number | null {
  if (value === null || typeof value === "number") return value;
  if (value instanceof Uint8Array) {
    const hex = Array.from(value.subarray(0, 32), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return `BLOB (${value.byteLength} bytes) · ${hex}${value.byteLength > 32 ? "…" : ""}`;
  }
  return String(value);
}

export function tableReader(db: Database, table: string) {
  const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
  const source = `FROM main.${quote(table)}`;
  const probe = db.prepare(`SELECT * ${source} LIMIT 0`);
  let columns: string[];
  try {
    columns = probe.getColumnNames();
  } finally {
    probe.free();
  }
  const countRows = (clause: string, terms: string[]) =>
    Number(db.exec(`SELECT COUNT(*) ${clause}`, terms)[0].values[0][0]);
  const total = countRows(source, []);

  return {
    columns,
    total,
    filter(search: string) {
      const terms = search ? columns.map(() => search) : [];
      const conditions = search
        ? columns.map(
            (column) =>
              `instr(cnpj_search_text(CAST(${quote(column)} AS TEXT)), ?) > 0`,
          )
        : [];
      const clause = search
        ? `${source} WHERE ${conditions.join(" OR ")}`
        : source;
      const count = search ? countRows(clause, terms) : total;

      return {
        count,
        read(offset: number, limit: number) {
          const statement = db.prepare(`SELECT * ${clause} LIMIT ? OFFSET ?`, [
            ...terms,
            limit,
            offset,
          ]);
          try {
            // sql.js accepts this option, which preserves SQLite's 64-bit integers.
            const get = statement.get as (
              params: null,
              options: { useBigInt: boolean },
            ) => unknown[];
            const rows: ReturnType<typeof displayValue>[][] = [];
            while (statement.step()) {
              rows.push(
                get
                  .call(statement, null, { useBigInt: true })
                  .map(displayValue),
              );
            }
            return rows;
          } finally {
            statement.free();
          }
        },
      };
    },
  };
}

export function searchText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
