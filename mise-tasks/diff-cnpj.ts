#!/usr/bin/env bun
//MISE description="Gera um SQLite com as diferenças entre duas competências do CNPJ"
//USAGE arg "<month>" help="Competência final no formato YYYY-MM"
import { Database, constants } from "bun:sqlite";
import { open, realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { hashIndex, type HashIndex } from "../lib/cnpj-hash.ts";
import { compareTable, createDiffSchema } from "../lib/cnpj-diff.ts";
import { layouts } from "../lib/cnpj-layout.ts";
import { inventory } from "../lib/cnpj-inventory.ts";

import { manifest, readonlyUri, snapshotFile } from "../lib/cnpj-snapshot.ts";

type Table = keyof typeof layouts;
const usage = "mise run diff-cnpj YYYY-MM";

function monthNumber(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Competência inválida: " + month);
  const [year, m] = month.split("-").map(Number);
  return year * 12 + m;
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args.length !== 1) throw new Error(usage);
  const [currentMonth] = args;
  const currentNumber = monthNumber(currentMonth);
  const previousDate = new Date(`${currentMonth}-01T00:00:00Z`);
  previousDate.setUTCDate(0);
  const previousMonth = `${previousDate.getUTCFullYear()}-${String(previousDate.getUTCMonth() + 1).padStart(2, "0")}`;
  if (currentNumber !== monthNumber(previousMonth) + 1)
    throw new Error("Não foi possível deduzir a competência anterior.");
  const root = resolve(import.meta.dir, "..");
  const previousPath = resolve(root, "sqlite", previousMonth);
  const currentPath = resolve(root, "sqlite", currentMonth);
  const output = resolve(currentPath, "diff.sqlite");
  const previous = await realpath(previousPath),
    current = await realpath(currentPath);
  if (previous === current)
    throw new Error("As duas bases devem ser distintas.");
  // Open only the two files for the current table. A full pair of
  // snapshots would exceed SQLite's default ATTACH limit.
  const tables = Object.keys(layouts) as Table[];
  async function files(path: string) {
    const split = (await stat(path)).isDirectory();
    return new Map(
      [manifest, ...tables]
        .sort()
        .map(
          (table) => [table, split ? snapshotFile(path, table) : path] as const,
        ),
    );
  }
  const oldFiles = await files(previous),
    newFiles = await files(current);
  function openLedgers() {
    const src = new Database(
      oldFiles.get(manifest)!,
      constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
    );
    try {
      src
        .query("ATTACH DATABASE ? AS atual")
        .run(readonlyUri(newFiles.get(manifest)!));
      src.run("PRAGMA query_only=ON");
      src.run("BEGIN");
      return src;
    } catch (error) {
      src.close();
      throw error;
    }
  }
  using ledgers = openLedgers();
  const a = inventory(ledgers, "main"),
    b = inventory(ledgers, "atual");
  if (
    a.archives.size !== b.archives.size ||
    [...a.archives].some((name) => !b.archives.has(name))
  )
    throw new Error(
      "Os manifestos têm conjuntos de ZIPs diferentes. Confira a cobertura das bases.",
    );
  const target = output;
  let initialize = true;
  try {
    await (await open(target, "wx")).close();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    initialize = false;
  }
  const sources = [
    ...new Set(oldFiles.values()),
    ...new Set(newFiles.values()),
  ];
  if (sources.includes(await realpath(target)))
    throw new Error("Destino igual à origem");
  using out = new Database(
    target,
    constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_URI,
  );
  // Allow larger sort runs when comparing partners and other repeated keys.
  out.run("PRAGMA main.cache_size=-131072");
  async function sourceSignature() {
    const identity = [];
    for (const path of sources) {
      const file = await stat(path, { bigint: true });
      identity.push([path, String(file.size), String(file.mtimeNs)]);
    }
    return JSON.stringify([previousMonth, currentMonth, identity]);
  }
  const signature = await sourceSignature();
  if (initialize || !out.query("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
    out.transaction(() => {
      out.run(
        "CREATE TABLE competencias (anterior TEXT NOT NULL, atual TEXT NOT NULL)",
      );
      out
        .query("INSERT INTO competencias VALUES (?,?)")
        .run(previousMonth, currentMonth);
      createDiffSchema(out);
      out.run("CREATE TABLE diff_origem (assinatura TEXT NOT NULL)");
      out.query("INSERT INTO diff_origem VALUES (?)").run(signature);
      out.run("CREATE TABLE diff_progresso (tabela TEXT PRIMARY KEY)");
    })();
  }
  if (
    out
      .query(
        "SELECT 1 FROM sqlite_schema WHERE name='mudancas' AND type='table'",
      )
      .get()
  )
    throw new Error(
      "Diff JSON antigo. Preserve o arquivo com outro nome antes de gerar o novo diff.",
    );
  if (!out.query("SELECT 1 FROM diff_origem WHERE assinatura=?").get(signature))
    throw new Error("As bases de origem mudaram desde o início deste diff.");
  for (const table of tables) {
    const done = () =>
      out.query("SELECT 1 FROM diff_progresso WHERE tabela=?").get(table);
    if (done()) continue;
    const oldPath = oldFiles.get(table)!;
    const newPath = newFiles.get(table)!;
    const oldCount = a.counts.get(table) ?? 0;
    const newCount = b.counts.get(table) ?? 0;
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
    const attach = (path: string, name: string) =>
      out.query(`ATTACH DATABASE ? AS ${name}`).run(readonlyUri(path));
    attach(oldPath, "anterior");
    attach(newPath, "atual");
    if (indexes) {
      attach(indexes[0].path, "hash_old");
      attach(indexes[1].path, "hash_new");
    }
    out
      .transaction(() => {
        if (done()) return;
        console.log(`Comparando ${table} (${method})`);
        compareTable(out, table, oldCount, newCount, indexes);
        out.query("INSERT INTO diff_progresso VALUES (?)").run(table);
      })
      .immediate();
    if (indexes) out.exec("DETACH DATABASE hash_old; DETACH DATABASE hash_new");
    out.exec("DETACH DATABASE anterior; DETACH DATABASE atual");
    console.log(
      `${table} | preparação ${((ready - started) / 1000).toFixed(2)}s | comparação ${((performance.now() - ready) / 1000).toFixed(2)}s`,
    );
  }
  if ((await sourceSignature()) !== signature)
    throw new Error("As bases de origem mudaram durante o diff.");
  console.log("Diff concluído: " + target);
}
if (import.meta.main) await main(Bun.argv.slice(2));
