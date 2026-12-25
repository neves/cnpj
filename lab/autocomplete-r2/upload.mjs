import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { monthPrefix, origin, prefix } from "./layout.mjs";

const [directory, month] = process.argv.slice(2);
const folder = resolve(directory);
const dataset = monthPrefix(month);
const publication = JSON.parse(await readFile(join(folder, "publication.json"), "utf8"));
if (publication.month !== month) throw new Error("Competência incorreta para publicação");

async function upload({ file, size, name, etag }, directory, type) {
  const key = `${directory}/${name}`;
  const existing = await fetch(`${origin}/${key}`, { method: "HEAD", signal: AbortSignal.timeout(15_000) });
  if (existing.ok) {
    if (Number(existing.headers.get("Content-Length")) === size && existing.headers.get("ETag") === `"${etag}"`) return;
    throw new Error(`A publicação já contém uma versão diferente de ${key}`);
  }
  if (existing.status !== 404) throw new Error(`Resposta inesperada para ${key}: ${existing.status}`);

  const command = Bun.spawn([
    "bunx", "wrangler@4.177.0", "r2", "object", "put", `cnpj/${key}`,
    "--file", join(folder, file), "--remote", "--content-type", type,
    "--cache-control", "public, max-age=31536000, immutable, no-transform",
  ], { stdout: "inherit", stderr: "inherit" });
  if (await command.exited) throw new Error(`Falha no upload de ${key}`);
}

for (let start = 0; start < publication.objects.length; start += 3) {
  const batch = publication.objects.slice(start, start + 3);
  const results = await Promise.allSettled(batch.map(object => upload(object, dataset, "application/octet-stream")));
  const failure = results.find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}

const modules = `${prefix}/client`;
await upload(publication.module, modules, "text/javascript");
console.log(`${origin}/${modules}/${publication.module.name}`);
