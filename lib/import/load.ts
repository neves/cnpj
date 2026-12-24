import { Database } from "bun:sqlite";
import { join } from "node:path";
import { nativeInsert, type layouts } from "../core/layout.ts";
import { archiveTable } from "../core/inventory.ts";
import { childUsage, event, phase, startTask } from "../core/log.ts";

startTask("base:importar:arquivos");
const [binary, source, target] = Bun.argv.slice(2);
const jobs = Number(Bun.env.CNPJ_IMPORT_JOBS ?? 2);
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 10)
  throw new Error("CNPJ_IMPORT_JOBS must be an integer between 1 and 10");
const manifest = join(target, "_cnpj_import.sqlite");
type Entry = { archive: string; size: number; done: number };
type Table = keyof typeof layouts;
const groups = new Map<Table, Entry[]>();
{
  using db = new Database(manifest, { readonly: true });
  for (const entry of db
    .query<Entry, []>(
      "SELECT archive,size,done FROM _cnpj_import ORDER BY archive, id",
    )
    .all()) {
    const table = archiveTable(entry.archive);
    if (entry.done) {
      event("archive.skip", { archive: entry.archive, table });
      continue;
    }
    if (!groups.has(table)) groups.set(table, []);
    groups.get(table)!.push(entry);
  }
}
const size = (list: Entry[]) => list.reduce((n, e) => n + e.size, 0);
// Start the largest categories first. A single writer per category
// preserves the exact CSV rowids even across retries.
const queue = [...groups].sort((a, b) => size(b[1]) - size(a[1]));
let failed = false;
async function worker(workerId: number) {
  while (!failed && queue.length) {
    const [table, entries] = queue.shift()!;
    const { sql, kinds } = nativeInsert(table);
    for (const { archive, size: bytes } of entries) {
      if (failed) return;
      const message = `Importing ${archive}`;
      if (Bun.env.CNPJ_LOG === "console") console.error(message);
      else console.log(message);
      const end = phase("archive.import", { table, archive, workerId, bytes }, message);
      const child = Bun.spawn(
        [
          binary,
          join(source, archive),
          join(target, table + ".sqlite"),
          manifest,
          archive,
          kinds,
          sql,
        ],
        { stdout: "pipe", stderr: "inherit" },
      );
      const code = await child.exited;
      const [rows, paddingBytes] = (await child.stdout.text())
        .trim()
        .split(" ")
        .map(Number);
      end(
        {
          rows,
          paddingBytes,
          exitCode: code,
          ...childUsage(child.resourceUsage()),
        },
        code !== 0,
      );
      if (code !== 0) {
        failed = true;
        throw new Error("Import failed for " + archive + ". Rerun to resume.");
      }
    }
  }
}
// Wait for in-flight commits before returning control to the shell.
const results = await Promise.allSettled(
  Array.from({ length: Math.min(jobs, queue.length) }, (_, i) => worker(i)),
);
for (const result of results)
  if (result.status === "rejected") throw result.reason;
