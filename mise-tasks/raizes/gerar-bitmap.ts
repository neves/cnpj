#!/usr/bin/env bun
//MISE description="Gera cnpj.bitmap a partir de empresas.sqlite"
//MISE alias="export-cnpj-bitmap"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
//USAGE arg "[diretorio]" help="Diretório que contém empresas.sqlite e recebe cnpj.bitmap"
import { startTask, phase } from "../../lib/core/log.ts";
import { Database } from "bun:sqlite";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
startTask("raizes:gerar-bitmap", Bun.argv[2]);

const [month, directory, ...extra] = Bun.argv.slice(2);
if (!month || extra.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
  throw new Error("Usage: mise run raizes:gerar-bitmap YYYY-MM [DIRETORIO]");
const project = resolve(import.meta.dir, "../..");
const folder = directory ? resolve(directory) : join(project, "data/sqlite", month);
const source = join(folder, "empresas.sqlite");
const output = join(folder, "cnpj.bitmap");
const bits = Buffer.alloc(100_000_000 / 8);
using db = new Database(source, { readonly: true });
const end = phase("bitmap.build");
for (const { cnpj_basico: root } of db
  .query("SELECT cnpj_basico FROM empresas WHERE cnpj_basico NOT GLOB '*[^0-9]*' ORDER BY cnpj_basico")
  .iterate() as Iterable<{ cnpj_basico: string | number }>) {
  let value: string;
  if (
    typeof root === "number" &&
    Number.isInteger(root) &&
    root >= 0 &&
    root < 100_000_000
  )
    value = String(root).padStart(8, "0");
  else value = String(root);
  if (!/^\d{8}$/.test(value)) {
    console.error(`Invalid eight-digit CNPJ root in ${source}`);
    process.exit(3);
  }
  const n = Number(value);
  bits[n >> 3] |= 1 << (n & 7);
}
end({ bytes: bits.length });
await mkdir(dirname(output), { recursive: true });
const tempDir = await mkdtemp(join(dirname(output), ".bitmap-"));
try {
  const partial = join(tempDir, "bitmap");
  await writeFile(partial, bits);
  await rename(partial, output);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
console.log(`${output} (${bits.length.toLocaleString()} bytes)`);
