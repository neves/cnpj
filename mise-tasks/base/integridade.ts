#!/usr/bin/env bun
//MISE description="Executa quick_check nas dez tabelas e no manifesto, sem ZIPs"
//MISE alias="quick-check-cnpj"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
import { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { layouts } from "../../lib/cnpj-layout.ts";
import { manifest, quickCheck, snapshotFile } from "../../lib/cnpj-snapshot.ts";

const [month, ...extra] = Bun.argv.slice(2);
if (!month || extra.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
  throw new Error("Usage: mise run base:integridade YYYY-MM");

const dir = resolve(import.meta.dir, "../../sqlite", month);
for (const table of [manifest, ...Object.keys(layouts)]) {
  const path = snapshotFile(dir, table);
  using db = new Database(path, { readonly: true });
  quickCheck(db, path);
}
console.log(`Integridade SQLite verificada para ${month}.`);
