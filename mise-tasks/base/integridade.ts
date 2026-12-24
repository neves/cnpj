#!/usr/bin/env bun
//MISE description="Executa quick_check nas dez tabelas e no manifesto, sem ZIPs"
//MISE alias="quick-check-cnpj"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
import { startTask, phase, childUsage } from "../../lib/core/log.ts";
import { checkFile } from "../../lib/release/check.ts";
import { resolve } from "node:path";
import { layouts } from "../../lib/core/layout.ts";
import { manifest, snapshotFile } from "../../lib/core/snapshot.ts";
startTask("base:integridade", Bun.argv[2]);

const [month, ...extra] = Bun.argv.slice(2);
if (!month || extra.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
  throw new Error("Usage: mise run base:integridade YYYY-MM");

const dir = resolve(import.meta.dir, "../../data/sqlite", month);
const ramMiB = Number(Bun.env.CNPJ_CHECK_RAM_MIB ?? 0);
if (!Number.isSafeInteger(ramMiB) || ramMiB < 0)
  throw new Error("CNPJ_CHECK_RAM_MIB must be a non-negative integer");
const files = [manifest, ...Object.keys(layouts)].map((table) =>
  snapshotFile(dir, table),
);
files.sort((a, b) => Bun.file(b).size - Bun.file(a).size);

// The largest table usually outweighs all others combined. Give it its own
// reader while keeping at most one RAM copy alive in the main process.
const worker =
  Bun.file(files[0]).size >= 64 * 1024 ** 2
    ? Bun.spawn(
        [
          process.execPath,
          resolve(import.meta.dir, "../../lib/release/check.ts"),
          files.shift()!,
        ],
        { stdout: "inherit", stderr: "inherit" },
      )
    : undefined;
const finish = worker && phase("sqlite.worker");
try {
  for (const path of files) checkFile(path, ramMiB);
} finally {
  if (worker) {
    const exitCode = await worker.exited;
    finish!(
      { exitCode, ...childUsage(worker.resourceUsage()) },
      exitCode !== 0,
    );
  }
}
if (worker && worker.exitCode !== 0)
  throw new Error("SQLite quick_check failed");
console.log(`Integridade SQLite verificada para ${month}.`);
