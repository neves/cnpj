#!/usr/bin/env bun
//MISE description="Importador alternativo em Bun com leitura nativa de ZIP"
//MISE alias="import-cnpj-native"
//USAGE arg "<zips>" help="Pasta com os ZIPs de uma competência"
//USAGE arg "[destino]" help="Pasta SQLite (padrão data/sqlite/YYYY-MM)"
import { startTask } from "../../lib/core/log.ts";
import { resolve } from "node:path";
import { archiveTable, type Batch, runImport } from "../../lib/import/import.ts";
import { memberText, zipMembers } from "../../lib/import/zip.ts";
if (import.meta.main) startTask("dev:importar-bun-nativo");

async function discover(dir: string) {
  const jobs = [];
  for (const archive of [
    ...new Bun.Glob("*.[zZ][iI][pP]").scanSync(dir),
  ].sort()) {
    const table = archiveTable(archive);
    for (const member of await zipMembers(resolve(dir, archive)))
      jobs.push({ ...member, archive, table });
  }
  if (!jobs.length) throw new Error("No ZIP members found in " + dir);
  return jobs;
}

// Latin-1 maps one byte to one code unit, so CSV positions are also ZIP checkpoints.
async function* batches(
  job: Awaited<ReturnType<typeof discover>>[number],
  offset: number,
  width: number,
): AsyncGenerator<Batch> {
  let rows: string[][] = [],
    row: string[] = [],
    field = "";
  let state: "start" | "plain" | "quoted" | "afterQuote" = "start";
  let pendingCR = false;
  const delimiter = /[;\r\n]/g;
  function finishRow() {
    row.push(field.endsWith("\0") ? field.replace(/\0+$/, "") : field);
    if (row.length !== width)
      throw new Error(`Expected ${width} fields, got ${row.length}`);
    rows.push(row);
    row = [];
    field = "";
  }
  for await (const chunk of memberText(job, offset)) {
    let p = 0;
    while (p < chunk.length) {
      if (pendingCR) {
        if (chunk[p] === "\n") p++;
        pendingCR = false;
        if (rows.length === 10000) {
          yield [offset + p, rows];
          rows = [];
        }
        if (p === chunk.length) break;
      }
      if (state === "quoted") {
        const quote = chunk.indexOf('"', p);
        if (quote < 0) {
          field += chunk.slice(p);
          break;
        }
        field += chunk.slice(p, quote);
        p = quote + 1;
        state = "afterQuote";
        continue;
      }
      if (state === "start" && chunk[p] === '"') {
        p++;
        state = "quoted";
        continue;
      }
      if (state === "afterQuote" && chunk[p] === '"') {
        field += '"';
        p++;
        state = "quoted";
        continue;
      }
      if (state !== "afterQuote") {
        delimiter.lastIndex = p;
        const match = delimiter.exec(chunk);
        if (!match) {
          field += chunk.slice(p);
          state = "plain";
          break;
        }
        field += chunk.slice(p, match.index);
        p = match.index;
      }
      const separator = chunk[p++];
      if (separator === ";") {
        row.push(field.endsWith("\0") ? field.replace(/\0+$/, "") : field);
        field = "";
        state = "start";
      } else if (separator === "\r" || separator === "\n") {
        finishRow();
        state = "start";
        pendingCR = separator === "\r";
        if (!pendingCR && rows.length === 10000) {
          yield [offset + p, rows];
          rows = [];
        }
      } else throw new Error("Unexpected character after closing CSV quote");
    }
    offset += chunk.length;
  }
  if (state === "quoted") throw new Error("Unterminated quoted CSV field");
  if (state !== "start" || row.length) finishRow();
  if (rows.length) yield [offset, rows];
}
if (import.meta.main) await runImport(discover, batches);
