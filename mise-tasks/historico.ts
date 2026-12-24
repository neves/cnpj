#!/usr/bin/env bun
//MISE description="Consolida os diffs mensais de países, municípios, CNAEs, motivos, naturezas jurídicas e qualificações dos GitHub Releases"
import { $ } from "bun";
import { Database } from "bun:sqlite";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import {
  historyTables,
  appendDiff,
  createHistory,
  diffSnapshots,
} from "../lib/history/historico.ts";
import { previousMonth } from "../lib/core/month.ts";

import {
  cache,
  months,
  releases,
  download,
} from "../lib/history/historico-releases.ts";
const output = "data/diffs/historico.sqlite";
await mkdir(cache, { recursive: true });
await mkdir("data/diffs", { recursive: true });
const work = await mkdtemp("data/diffs/.historico-");
try {
  const target = work + "/historico.sqlite";
  using db = new Database(target);
  createHistory(db);
  for (const [index, month] of months.entries()) {
    if (!index) continue;
    const previous = previousMonth(month);
    if (months[index - 1] !== previous)
      throw new Error("Release ausente: " + previous);
    console.log(month, historyTables.join(", "));
    const suffix = previous + "--" + month + ".sqlite";
    const combined = "diff-" + suffix + ".zst";
    const has = (name: string) =>
      releases.get(month)!.some((a) => a.name === name);
    const extracted = work + "/diff.sqlite";
    for (const table of historyTables) {
      const single = "diff-" + table + "-" + suffix;
      if (has(single)) {
        appendDiff(db, month, await download(month, single), single, table);
      } else if (has(combined)) {
        if (!(await Bun.file(extracted).exists())) {
          const archive = await download(month, combined);
          await $`zstd -dq ${archive} -o ${extracted}`;
        }
        appendDiff(db, month, extracted, combined, table);
      } else {
        async function snapshot(m: string) {
          const name = table + ".sqlite";
          if (releases.get(m)?.some((a) => a.name === name))
            return download(m, name);
          const archive = await download(m, name + ".zst");
          const path = work + "/" + m + "-" + name;
          await $`zstd -dfq ${archive} -o ${path}`;
          return path;
        }
        const diff = work + "/" + single;
        diffSnapshots(
          diff,
          month,
          await snapshot(previous),
          await snapshot(month),
          table,
        );
        appendDiff(
          db,
          month,
          diff,
          "comparação de " + table + ".sqlite",
          table,
        );
        await rm(diff);
      }
    }
    await rm(extracted, { force: true });
  }
  db.close();
  await rename(target, output);
  console.log(output);
} finally {
  await rm(work, { recursive: true, force: true });
}
