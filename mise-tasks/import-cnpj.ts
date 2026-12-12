#!/usr/bin/env bun
// bun import-cnpj.ts [archive-directory] [snapshot-directory]
// https://www.gov.br/receitafederal/dados/cnpj-metadados.pdf
import { resolve } from "node:path";
import { csvBatches, listArchive } from "../lib/cnpj-archive.ts";
import {
  archiveTable,
  type Batch,
  type Member,
  layouts,
  runImport,
} from "../lib/cnpj-import.ts";
export { layouts };

export function discover(dir: string) {
  const jobs = [];
  for (const archive of [
    ...new Bun.Glob("*.[zZ][iI][pP]").scanSync(dir),
  ].sort()) {
    const table = archiveTable(archive);
    const path = resolve(dir, archive);
    for (const { id, member, size, crc } of listArchive(path))
      jobs.push({ archive, path, table, id, member, size, crc });
  }
  if (!jobs.length) throw new Error("No ZIP members found in " + dir);
  return jobs;
}

async function* batches(
  { path, member, crc, size }: Member,
  offset: number,
  width: number,
): AsyncGenerator<Batch> {
  const info = listArchive(path)[0];
  if (info.member !== member || info.size !== size || info.crc !== crc)
    throw new Error("ZIP member changed during import");
  yield* csvBatches(path, member, offset, 10_000, width);
}
if (import.meta.main) await runImport(discover, batches);
