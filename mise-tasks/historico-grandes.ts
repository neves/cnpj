#!/usr/bin/env bun
//MISE description="Gera históricos separados de empresas, simples, socios e estabelecimentos"
//USAGE arg "[tabela]" help="Opcional. Sem argumento, gera as quatro tabelas em sequência."
import { $ } from "bun";
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import {
  cache,
  months,
  releases,
  download,
} from "../lib/history/historico-releases.ts";
import {
  largeTables,
  type LargeTable,
  openLargeHistory,
  appendLargeDiff,
} from "../lib/history/historico-grande.ts";
import { diffSignature, previousMonth } from "../lib/core/month.ts";

async function localDiff(table: LargeTable, month: string, work: string) {
  const path = "data/sqlite/" + month + "/diff.sqlite";
  if (await Bun.file(path).exists()) {
    using db = new Database(path, { readonly: true });
    if (db.query("SELECT 1 FROM diff_progresso WHERE tabela=?").get(table))
      return { path, source: path };
  }
  const before = "data/sqlite/" + previousMonth(month) + "/" + table + ".sqlite";
  const after = "data/sqlite/" + month + "/" + table + ".sqlite";
  if (
    table === "estabelecimentos" &&
    [previousMonth(month), month].includes("2024-12")
  )
    throw new Error("Cobertura parcial sem diff disponível: " + month);
  const name = "/local-" + table + "-" + month + ".sqlite";
  const pathInCache = cache + name;
  const receipt = Bun.file(pathInCache + ".json");
  const signature = () =>
    diffSignature(previousMonth(month), month, [before, after, pathInCache]);
  if (
    !(await Bun.file(pathInCache).exists()) ||
    !(await receipt.exists()) ||
    (await receipt.text()) !== (await signature())
  ) {
    const diff = work + name;
    await $`bun .github/comparar-tabela.ts ${month} ${table} ${before} ${after} ${diff}`;
    await rename(diff, pathInCache);
    await Bun.write(receipt, await signature());
  }
  return {
    path: pathInCache,
    source: "comparação local de " + table + ".sqlite",
  };
}

async function consolidate(table: LargeTable, work: string, extracted: string) {
  const output = "data/diffs/" + table + "_historico.sqlite";
  const target = work + "/" + table + ".sqlite";
  using db = openLargeHistory(target, table);
  const pending = months.slice(1).map((month, index) => {
    const previous = previousMonth(month);
    if (months[index] !== previous)
      throw new Error("Release ausente: " + previous);
    const suffix = previous + "--" + month + ".sqlite";
    const single = "diff-" + table + "-" + suffix;
    const combined = "diff-" + suffix + ".zst";
    const has = (name: string) =>
      releases.get(month)!.some((a) => a.name === name);
    return {
      month,
      name: has(single) ? single : has(combined) ? combined : null,
    };
  });
  async function prepare({ month, name }: (typeof pending)[number]) {
    if (!name) return localDiff(table, month, work);
    const path = join(extracted, name.replace(/\.zst$/, ""));
    if (await Bun.file(path).exists()) return { path, source: name };
    const file = await download(month, name);
    if (!name.endsWith(".zst")) return { path: file, source: name };
    await $`zstd -dq ${file} -o ${path}`;
    return { path, source: name };
  }
  for (let i = 0; i < pending.length;) {
    const n = pending[i].name?.startsWith("diff-" + table + "-") ? 4 : 1;
    const batch = pending.slice(i, i + n);
    const inputs = await Promise.all(batch.map(prepare));
    for (const [j, { path, source }] of inputs.entries()) {
      const month = batch[j].month;
      const counts = appendLargeDiff(db, table, month, path, source);
      console.log(table, month, JSON.stringify(counts));
    }
    i += n;
  }
  if (db.query("PRAGMA quick_check").values().flat().join() !== "ok")
    throw new Error("Falha de integridade: " + table);
  db.close();
  await rename(target, output);
  console.log("Concluído", output);
}

if (import.meta.main) {
  const selected = Bun.argv[2];
  const tables = largeTables.filter((t) => !selected || t === selected);
  if (!tables.length || Bun.argv.length > 3) throw new Error("Tabela inválida");
  await mkdir(cache, { recursive: true });
  await mkdir("data/diffs", { recursive: true });
  const scratch = join(
    Bun.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
    "cnpj",
  );
  await mkdir(scratch, { recursive: true });
  const work = await mkdtemp("data/diffs/.historico-grandes-");
  let extracted: string | undefined;
  try {
    extracted = await mkdtemp(join(scratch, "historico-"));
    for (const table of tables) await consolidate(table, work, extracted);
  } finally {
    await rm(work, { recursive: true, force: true });
    if (extracted) await rm(extracted, { recursive: true, force: true });
  }
}
