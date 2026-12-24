#!/usr/bin/env bun
//MISE description="Importador alternativo em Bun com unzip"
//MISE alias="import-cnpj"
//USAGE arg "<zips>" help="Pasta com os ZIPs de uma competência"
//USAGE arg "[destino]" help="Pasta SQLite (padrão data/sqlite/YYYY-MM)"
// https://www.gov.br/receitafederal/dados/cnpj-metadados.pdf
import { startTask } from "../../lib/core/log.ts";
import { csvBatches, discover, listArchive } from "../../lib/release/archive.ts";
import { type Batch, type Member, runImport } from "../../lib/import/import.ts";
if (import.meta.main) startTask("dev:importar-bun");

async function* batches(
  { path, member, crc, size }: Member,
  offset: number,
  width: number,
): AsyncGenerator<Batch> {
  const info = (await listArchive(path))[0];
  if (info.member !== member || info.size !== size || info.crc !== crc)
    throw new Error("ZIP member changed during import");
  yield* csvBatches(path, member, offset, 10_000, width);
}
if (import.meta.main) await runImport(discover, batches);
