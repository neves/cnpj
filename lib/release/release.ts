import { numericCnpjPredicate } from "../core/layout.ts";
import { Database } from "bun:sqlite";
import { mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { indexedRowCount } from "../core/hash.ts";
import { layouts } from "../core/layout.ts";
import { phase, startTask } from "../core/log.ts";
import { previousMonth, readJson, snapshotStamp, stamp } from "../core/month.ts";

const maxAssetBytes = 1_916_238_762;
const GiB = 1024 ** 3;
const establishmentCompression = [
  { maxBytes: 8 * GiB, level: 3 },
  { maxBytes: 9 * GiB, level: 5 },
  { maxBytes: Infinity, level: 6 },
];
const tables = Object.keys(layouts) as (keyof typeof layouts)[];
type Asset = { file: string; bytes: number; sha256: string };
type RemoteAsset = {
  id: number;
  name: string;
  size: number;
  digest: string | null;
  state: string;
};
type Release = { databaseId: number; isDraft: boolean; url: string };

async function command(args: string[], capture = false) {
  const child = Bun.spawn(args, { stdout: capture ? "pipe" : "inherit", stderr: "inherit" });
  const output = capture ? await child.stdout!.text() : "";
  if (await child.exited) throw new Error(`Falha ao executar ${args[0]} ${args[1]}`);
  return output;
}

async function fileCommand(
  stage: "release.compress" | "release.upload",
  file: string,
  bytes: number,
  args: string[],
  compressionLevel?: number,
) {
  const end = phase(stage, { file, bytes, compressionLevel });
  const started = performance.now();
  let failed = true;
  try {
    await command(args);
    failed = false;
  } finally {
    end({}, failed);
    const seconds = ((performance.now() - started) / 1000).toFixed(3);
    const action = stage === "release.compress" ? "Compactação" : "Upload";
    console.log(`${action} de ${file} ${failed ? "falhou após" : "levou"} ${seconds}s`);
  }
}

async function describeAsset(dir: string, file: string): Promise<Asset> {
  const data = Bun.file(join(dir, file));
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of data.stream()) hasher.update(chunk);
  if (data.size > maxAssetBytes) throw new Error(`Anexo acima do limite: ${file}`);
  return { file, bytes: data.size, sha256: hasher.digest("hex") };
}

async function pack(source: string, name: string, work: string) {
  const before = await stamp(source);
  const bytes = before[2];
  const compressed = name + ".zst";
  const path = join(work, compressed);
  const level = name === "estabelecimentos.sqlite"
    ? establishmentCompression.find(({ maxBytes }) => bytes <= maxBytes)!.level
    : 3;
  console.log(`Compactando ${name} (${bytes} bytes, Zstd nível ${level})`);
  await fileCommand("release.compress", name, bytes, [
    "zstd", "-q", `-${level}`, "-T2", "--check", "-o", path, "--", source,
  ], level);
  const packedBytes = (await stat(path)).size;
  const count = Math.ceil(packedBytes / maxAssetBytes);
  if (count > 1000) throw new Error(`Partes demais: ${name}`);
  const files = [];
  if (count === 1) {
    files.push(compressed);
  } else {
    const prefix = join(work, ".split-");
    await command([
      "split", "-b", String(Math.ceil(packedBytes / count)),
      "--numeric-suffixes=1", "-a", "4", "--", path, prefix,
    ]);
    for (let i = 1; i <= count; i++) {
      const file = `${compressed}.part${i}of${count}`;
      await rename(prefix + String(i).padStart(4, "0"), join(work, file));
      files.push(file);
    }
    await rm(path);
  }

  // Verify the actual download parts, in manifest order, against the SQLite.
  await command([
    "bash", "-o", "pipefail", "-c",
    'source=$1; shift; cat -- "$@" | zstd -qdc | cmp - "$source"',
    "verify", source, ...files.map((file) => join(work, file)),
  ]);
  if (JSON.stringify(before) !== JSON.stringify(await stamp(source)))
    throw new Error(`Arquivo alterado durante a compactação: ${source}`);
  const assets = [];
  for (const file of files) assets.push(await describeAsset(work, file));
  return { file: name, bytes, nivel_zstd: level, assets };
}

async function findRelease(tag: string, repo: string): Promise<Release | undefined> {
  const result = Bun.spawnSync([
    "gh", "release", "view", tag, "-R", repo, "--json", "databaseId,isDraft,url",
  ]);
  if (result.exitCode === 0) return JSON.parse(result.stdout.toString());
  if (result.stderr.toString().trim() !== "release not found")
    throw new Error(result.stderr.toString().trim());
}

async function publish(tag: string, repo: string, month: string, work: string, assets: Asset[], draft?: Release) {
  if (!draft) {
    await command([
      "gh", "release", "create", tag, "-R", repo, "--draft", "--latest=false",
      "--title", `CNPJ — ${month}`, "--notes-file", join(work, "NOTES.md"),
    ]);
    draft = await findRelease(tag, repo);
  }
  if (!draft?.isDraft) throw new Error(`Rascunho indisponível: ${tag}`);
  const path = `repos/${repo}/releases/${draft.databaseId}/assets`;
  async function remoteAssets(): Promise<RemoteAsset[]> {
    return JSON.parse(await command(["gh", "api", "--paginate", "--slurp", path + "?per_page=100"], true)).flat();
  }
  const expected = new Map(assets.map((asset) => [asset.file, asset]));
  function matches(remote: RemoteAsset, local: Asset) {
    return remote.state === "uploaded" && remote.size === local.bytes &&
      remote.digest === "sha256:" + local.sha256;
  }
  const existing = await remoteAssets();
  const uploaded = new Set<string>();
  for (const remote of existing) {
    const local = expected.get(remote.name);
    if (!local) throw new Error(`Anexo inesperado no rascunho: ${remote.name}`);
    if (remote.state === "starter") {
      await command(["gh", "api", "-X", "DELETE", `repos/${repo}/releases/assets/${remote.id}`]);
    } else if (matches(remote, local)) {
      uploaded.add(remote.name);
    } else {
      throw new Error(`Anexo divergente no rascunho: ${remote.name}`);
    }
  }
  for (const asset of assets) {
    if (uploaded.has(asset.file)) continue;
    console.log(`Enviando ${asset.file} (${asset.bytes} bytes)`);
    await fileCommand("release.upload", asset.file, asset.bytes, [
      "gh", "release", "upload", tag, "-R", repo, join(work, asset.file),
    ]);
  }
  const remote = await remoteAssets();
  if (remote.length !== assets.length || remote.some((asset) => {
    const local = expected.get(asset.name);
    return !local || !matches(asset, local);
  })) throw new Error("A lista de anexos ou os SHA-256 do GitHub divergem");
  await command([
    "gh", "release", "edit", tag, "-R", repo, "--draft=false", "--latest=false",
    "--notes-file", join(work, "NOTES.md"),
  ]);
  const published = await findRelease(tag, repo);
  if (!published || published.isDraft) throw new Error("O release continua em rascunho");
  console.log(published.url);
}

const [month, ...flags] = Bun.argv.slice(2);
if (!month || (flags.length && !(flags.length === 1 && flags[0] === "--preparar")))
  throw new Error("Uso: mise run mes:publicar YYYY-MM [--preparar]");
const prev = previousMonth(month);
startTask("mes:publicar", month);
const prepare = flags.includes("--preparar");
const root = resolve(import.meta.dir, "../..");
const source = join(root, "data/sqlite", month);
const tag = `cnpj-${month}`;
const repo = prepare ? "" : JSON.parse(await command(["gh", "repo", "view", "--json", "nameWithOwner"], true)).nameWithOwner;
const draft = prepare ? undefined : await findRelease(tag, repo);
if (draft && !draft.isDraft) {
  console.log(`Já publicado: ${draft.url}`);
  process.exit(0);
}

const ledgerPath = join(source, "_cnpj_import.sqlite");
for (const table of [...tables, "_cnpj_import", "diff"]) {
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    if (await Bun.file(join(source, table + ".sqlite" + suffix)).exists())
      throw new Error(`Arquivo auxiliar SQLite presente: ${table}.sqlite${suffix}`);
  }
}
using ledger = new Database(ledgerPath, { readonly: true });
const archives = ledger.query<{ archive: string; done: number }, []>(
  "SELECT archive, done FROM _cnpj_import ORDER BY archive, id",
).all();
if (!archives.length || archives.some(({ done }) => done !== 1))
  throw new Error(`Importação incompleta: ${month}`);
const versions = ledger.query<{ version: number }, []>(
  "SELECT version FROM _cnpj_transform ORDER BY version",
).all().map(({ version }) => version);
if (![5, 7, 8].every((version) => versions.includes(version)) ||
    !ledger.query("SELECT 1 FROM main.sqlite_schema WHERE name='_cnpj_numeric_excluded'").get())
  throw new Error(`Transformação incompleta: ${month}`);
const release = await readJson<{ url: string }>(join(root, "data/sqlite/.monthly", month + ".release.json"));
const snapshot = await snapshotStamp(source);

const tmp = join(root, "tmp");
await mkdir(tmp, { recursive: true });
const work = await mkdtemp(join(tmp, `release-${month}.`));
let preserve = false;
try {
  const files: (Awaited<ReturnType<typeof pack>> & { rows?: number })[] = [];
  for (const table of tables) {
    const name = table + ".sqlite";
    const path = join(source, name);
    using db = new Database(path, { readonly: true });
    const rows = await indexedRowCount(path, table) ??
      db.query<{ n: number }, []>(`SELECT count(*) AS n FROM "${table}"`).get()!.n;
    files.push({ ...await pack(path, name, work), rows });
  }
  const bitmap = join(source, "cnpj.bitmap");
  if (await Bun.file(bitmap).exists()) files.push(await pack(bitmap, "cnpj.bitmap", work));

  let diffBase: string | null = null;
  const diffPath = join(source, "diff.sqlite");
  if (await Bun.file(diffPath).exists()) {
    using diff = new Database(diffPath, { readonly: true });
    const months = diff.query("SELECT * FROM competencias").values();
    const progress = new Set(diff.query<{ tabela: string }, []>(
      "SELECT tabela FROM diff_progresso",
    ).all().map(({ tabela }) => tabela));
    if (JSON.stringify(months) === JSON.stringify([[prev, month]]) &&
        tables.every((table) => progress.has(table) && !diff.query(
          `SELECT 1 FROM ${table} WHERE NOT (${numericCnpjPredicate(table)}) LIMIT 1`,
        ).get())) {
      files.push(await pack(diffPath, `diff-${prev}--${month}.sqlite`, work));
      diffBase = prev;
    }
  }
  if (JSON.stringify(snapshot) !== JSON.stringify(await snapshotStamp(source)))
    throw new Error(`A base mudou durante a preparação do release: ${month}`);
  await Bun.write(join(work, "manifest.json"), JSON.stringify({
    competencia: month, origem: release?.url ?? null, arquivos_zip_confirmados: archives.length,
    versoes_transformacao: versions, diff_base: diffBase, arquivos: files,
  }, null, 2) + "\n");
  const assets = [...files.flatMap(({ assets }) => assets), await describeAsset(work, "manifest.json")];
  await Bun.write(join(work, "SHA256SUMS"), assets.map(({ sha256, file }) => `${sha256}  ${file}\n`).join(""));
  assets.push(await describeAsset(work, "SHA256SUMS"));
  if (assets.length > 1000) throw new Error("O release excederia 1.000 anexos");
  const split = files.find(({ file }) => file === "estabelecimentos.sqlite")!.assets;
  const extract = split.length === 1
    ? "zstd -d estabelecimentos.sqlite.zst"
    : `cat ${split.map(({ file }) => file).join(" ")} | zstd -d -o estabelecimentos.sqlite`;
  const notes = [
    `Base SQLite dos dados abertos do CNPJ para **${month}**, com as dez tabelas da competência.`,
    release?.url && `[Origem dos ZIPs](${release.url})`,
    "O `manifest.json` registra a contagem de linhas e a ordem das partes. Use `sha256sum -c SHA256SUMS` após baixar os anexos.",
    "Para extrair estabelecimentos, baixe todos os arquivos correspondentes e execute:\n\n```sh\n" + extract + "\n```",
    diffBase && `O diff compara ${diffBase} com ${month}.`,
    (month === "2024-12" || diffBase === "2024-12") &&
      "A partição 3 de estabelecimentos de dezembro de 2024 está ausente porque o ZIP disponível pertencia a outubro.",
  ].filter(Boolean).join("\n\n") + "\n";
  await Bun.write(join(work, "NOTES.md"), notes);

  if (prepare) {
    preserve = true;
    console.log(work);
  } else {
    await publish(tag, repo, month, work, assets, draft);
  }
} finally {
  if (!preserve) await rm(work, { recursive: true, force: true });
}
