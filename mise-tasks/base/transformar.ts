#!/usr/bin/env bun
//MISE description="Atualiza uma base existente e deduplica registros"
//MISE alias="transform-cnpj"
//USAGE arg "<base>" help="Pasta da base SQLite"
import { startTask } from "../../lib/core/log.ts";
import { Database } from "bun:sqlite";
import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { layouts } from "../../lib/core/layout.ts";
import { prepareHashes } from "../../lib/core/hash.ts";
import { snapshotFile } from "../../lib/core/snapshot.ts";
import { transformFiles } from "../../lib/import/transform.ts";

startTask("base:transformar",basename(Bun.argv[2]??""));
const args = Bun.argv.slice(2);
const originalSizes: Record<string, Record<string, number>> = {
  "2023-05": {
    "_cnpj_import.sqlite": 12288,
    "cnaes.sqlite": 106496,
    "empresas.sqlite": 4862844928,
    "estabelecimentos.sqlite": 12014714880,
    "motivos.sqlite": 8192,
    "municipios.sqlite": 143360,
    "naturezas.sqlite": 16384,
    "paises.sqlite": 16384,
    "qualificacoes.sqlite": 8192,
    "simples.sqlite": 2670739456,
    "socios.sqlite": 2442997760,
  },
  "2023-06": {
    "_cnpj_import.sqlite": 12288,
    "cnaes.sqlite": 106496,
    "empresas.sqlite": 4890726400,
    "estabelecimentos.sqlite": 12091273216,
    "motivos.sqlite": 8192,
    "municipios.sqlite": 143360,
    "naturezas.sqlite": 16384,
    "paises.sqlite": 16384,
    "qualificacoes.sqlite": 8192,
    "simples.sqlite": 2692976640,
    "socios.sqlite": 2453225472,
  },
  "2023-07": {
    "_cnpj_import.sqlite": 12288,
    "cnaes.sqlite": 106496,
    "empresas.sqlite": 4919599104,
    "estabelecimentos.sqlite": 12170788864,
    "motivos.sqlite": 8192,
    "municipios.sqlite": 143360,
    "naturezas.sqlite": 16384,
    "paises.sqlite": 16384,
    "qualificacoes.sqlite": 8192,
    "simples.sqlite": 2715156480,
    "socios.sqlite": 2465148928,
  },
};
if (args.length === 1 && args[0] === "--help") {
  console.log("Usage: mise run base:transformar SNAPSHOT_DIRECTORY");
} else {
  if (args.length !== 1)
    throw new Error("Expected a snapshot directory. See --help.");
  const directory = resolve(args[0]);
  const baseline = Bun.env.CNPJ_ESTABLISHMENT_BASELINE;
  const approvals = Bun.env.CNPJ_ESTABLISHMENT_ARCHIVE_COPIES;
  const archivedCopies = approvals ? JSON.parse(await readFile(approvals, "utf8")) : [];
  if (!Array.isArray(archivedCopies))
    throw new Error("CNPJ_ESTABLISHMENT_ARCHIVE_COPIES must contain an array");
  const month = basename(directory);
  const receiptPath = resolve(directory, `../.monthly/${month}.validated.json`);
  let receipt: { database: Record<string, number[]> } | undefined;
  try {
    receipt = JSON.parse(await readFile(receiptPath, "utf8"));
  } catch {
    // New snapshots have no prior receipt; their current sizes become baseline.
  }
  const files = ["_cnpj_import", ...Object.keys(layouts)].sort();
  const before = Object.fromEntries(
    await Promise.all(
      files.map(async (table) => {
        const file = `${table}.sqlite`;
        const recorded =
          originalSizes[month]?.[file] ?? receipt?.database?.[file]?.[2];
        const size =
          recorded ?? (await stat(snapshotFile(directory, table))).size;
        return [file, size] as const;
      }),
    ),
  );
  const result = await transformFiles(
    directory,
    baseline ? resolve(baseline) : undefined,
    Bun.env.CNPJ_ESTABLISHMENT_LATEST_STATUS === "1",
    Bun.env.CNPJ_ESTABLISHMENT_MERGE_TIES === "1",
    archivedCopies,
  );
  let storage = await Promise.all(
    files.map(async (table) => {
      const file = `${table}.sqlite`;
      return [
        file,
        before[file],
        (await stat(snapshotFile(directory, table))).size,
      ] as const;
    }),
  );
  {
    using ledger = new Database(snapshotFile(directory, "_cnpj_import"));
    ledger.exec(`
      CREATE TABLE IF NOT EXISTS _cnpj_storage (
        file TEXT PRIMARY KEY,
        original_bytes INTEGER NOT NULL,
        final_bytes INTEGER NOT NULL,
        saved_bytes INTEGER NOT NULL,
        saved_percent REAL NOT NULL
      )
    `);
    const original = ledger.query<{ original_bytes: number }, [string]>(
      "SELECT original_bytes FROM _cnpj_storage WHERE file=?",
    );
    const save = ledger.query(`
      INSERT INTO _cnpj_storage VALUES (?,?,?,?,?)
      ON CONFLICT(file) DO UPDATE SET final_bytes=excluded.final_bytes,
        saved_bytes=excluded.saved_bytes, saved_percent=excluded.saved_percent
      WHERE final_bytes IS NOT excluded.final_bytes
         OR saved_bytes IS NOT excluded.saved_bytes
         OR saved_percent IS NOT excluded.saved_percent
    `);
    function record(file: string, oldSize: number, newSize: number) {
      const baseline = original.get(file)?.original_bytes ?? oldSize;
      const saved = baseline - newSize;
      save.run(
        file,
        baseline,
        newSize,
        saved,
        baseline ? (100 * saved) / baseline : 0,
      );
      return [file, baseline, newSize] as const;
    }
    ledger
      .transaction(() => {
        storage = storage.map(([file, oldSize, newSize]) =>
          record(file, oldSize, newSize),
        );
        // Include pages allocated by the storage report itself before commit.
        const { bytes } = ledger
          .query<
            { bytes: number },
            []
          >("SELECT page_count * page_size AS bytes FROM pragma_page_count, pragma_page_size")
          .get()!;
        storage = storage.map((row) =>
          row[0] === "_cnpj_import.sqlite"
            ? record(row[0], row[1], bytes)
            : row,
        );
      })
      .immediate();
  }
  console.log("Storage change by SQLite file (before -> after; saved):");
  for (const [file, oldSize, newSize] of storage) {
    const saved = oldSize - newSize;
    const percent = oldSize ? (100 * saved) / oldSize : 0;
    console.log(
      `  ${file}: ${oldSize.toLocaleString()} -> ${newSize.toLocaleString()} bytes; ${saved.toLocaleString()} bytes (${percent.toFixed(2)}%)`,
    );
  }
  const counts = await prepareHashes(
    directory,
    Bun.env.CNPJ_DEFER_ESTABLISHMENT_HASH === "1" ? "estabelecimentos" : undefined,
  );
  const companies = counts.get("empresas") ?? 0;
  console.log(
    `Transform v8 complete | ${result.converted} tables converted | ${result.removed} duplicate companies removed | ${result.establishmentsRemoved} duplicate establishments removed | ${companies.toLocaleString()} companies retained`,
  );
}
