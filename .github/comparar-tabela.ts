import { Database, constants } from "bun:sqlite";
import { open, realpath } from "node:fs/promises";
import { compareTableFiles, createDiffSchema } from "../lib/history/diff.ts";
import { layouts } from "../lib/core/layout.ts";
import { startTask } from "../lib/core/log.ts";
import { diffSignature, previousMonth } from "../lib/core/month.ts";
import { quickCheck } from "../lib/core/snapshot.ts";

const [month, tableName, oldFile, newFile, output, ...extra] = Bun.argv.slice(2);
if (!month || !Object.hasOwn(layouts, tableName) || !oldFile || !newFile || !output || extra.length)
  throw new Error("Uso: comparar-tabela.ts MES TABELA SQLITE_ANTERIOR SQLITE_ATUAL DESTINO");
const table = tableName as keyof typeof layouts;
const previous = previousMonth(month);
startTask("mes:comparar-tabela", month);
const sources = await Promise.all([realpath(oldFile), realpath(newFile)]);
const [oldPath, newPath] = sources;
if (oldPath === newPath) throw new Error("As duas bases devem ser distintas.");
const signature = await diffSignature(previous, month, sources);

function count(path: string) {
  using db = new Database(path, { readonly: true });
  return db.query<{ total: number }, []>(`SELECT count(*) total FROM ${table}`).get()!.total;
}

const oldCount = count(oldPath);
const newCount = count(newPath);
await (await open(output, "wx")).close();
using out = new Database(output, constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_URI);
out.run("PRAGMA main.cache_size=-131072");
out.transaction(() => {
  out.run("CREATE TABLE competencias (anterior TEXT NOT NULL, atual TEXT NOT NULL)");
  out.query("INSERT INTO competencias VALUES (?,?)").run(previous, month);
  createDiffSchema(out, [table]);
})();
await compareTableFiles(out, table, oldPath, newPath, oldCount, newCount);
if ((await diffSignature(previous, month, sources)) !== signature)
  throw new Error("As bases de origem mudaram durante o diff.");
quickCheck(out, output);
console.log("Diferenças:", out.query("SELECT operacao, quantidade FROM resumo ORDER BY operacao").all());
console.log("Diff concluído: " + output);
