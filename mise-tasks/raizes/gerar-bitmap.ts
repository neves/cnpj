#!/usr/bin/env bun
//MISE description="Gera cnpj.bitmap a partir de empresas.sqlite"
//MISE alias="export-cnpj-bitmap"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
import { startTask, phase } from "../../lib/cnpj-log.ts";
import { Database } from "bun:sqlite";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
startTask("raizes:gerar-bitmap", Bun.argv[2]);

const args = Bun.argv.slice(2);
if (args.length !== 1 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(args[0]))
  throw new Error("Usage: mise run raizes:gerar-bitmap YYYY-MM");
const month = args[0];
const project = resolve(import.meta.dir, "../..");
const source = join(project, "sqlite", month, "empresas.sqlite");
const output = join(project, "sqlite", month, "cnpj.bitmap");
const bits = Buffer.alloc(100_000_000 / 8);
using db = new Database(source, { readonly: true });
const end = phase("bitmap.build");
for (const { cnpj_basico: root } of db
  .query("SELECT cnpj_basico FROM empresas ORDER BY cnpj_basico")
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
  if (!/^\d{8}$/.test(value))
    throw new Error(`Invalid eight-digit CNPJ root in ${source}`);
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
