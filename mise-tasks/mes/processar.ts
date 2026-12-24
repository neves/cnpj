#!/usr/bin/env bun
//MISE description="Prepara dois meses, valida o diff e publica a competência"
//MISE alias="monthly-cnpj"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
//USAGE flag "--sem-publicar" help="Conclui o fluxo local sem enviar um release ao GitHub"
import { startTask, phase, childUsage, event } from "../../lib/core/log.ts";
import { checkZips, goodZip } from "../../lib/release/archive.ts";
import { indexedRowCount } from "../../lib/core/hash.ts";
import { openSnapshot, quickCheck } from "../../lib/core/snapshot.ts";
import {
  type ValidationReceipt,
  type DiffReceipt,
  readJson,
  previousMonth,
  snapshotFiles,
  snapshotStamp,
  stamp,
} from "../../lib/core/month.ts";
import { layouts } from "../../lib/core/layout.ts";
import { Database } from "bun:sqlite";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

const root = resolve(import.meta.dir, "../..");
const tasks = join(root, "mise-tasks");
const stateDir = join(root, "data/sqlite/.monthly");
const mirror = (
  Bun.env.CNPJ_MIRROR_URL ??
  "https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos"
).replace(/\/$/, "");
const tables = new Set(Object.keys(layouts));
const args = Bun.argv.slice(2);

function run(args: string[], cwd = root, input?: string) {
  const command = args[0] === "aria2c" ? "aria2c" : basename(args[1]);
  const end = phase("command", { command });
  const result = Bun.spawnSync(args, {
    cwd,
    stdin: input === undefined ? "ignore" : Buffer.from(input),
    env: {
      ...Bun.env,
      SQLITE_TMPDIR: Bun.env.SQLITE_TMPDIR ?? join(root, "data/sqlite"),
    },
    stdout: "inherit",
    stderr: "inherit",
  });
  end(
    { exitCode: result.exitCode, ...childUsage(result.resourceUsage) },
    result.exitCode !== 0,
  );
  if (result.exitCode !== 0)
    throw new Error(`Command failed (${result.exitCode}): ${args.join(" ")}`);
}
async function saveJson(path: string, data: unknown) {
  await mkdir(join(path, ".."), { recursive: true });
  const temporary = path + ".new";
  await Bun.write(temporary, JSON.stringify(data));
  await rename(temporary, path);
}
const database = (month: string) => join(root, "data/sqlite", month);
function open(path: string) {
  return new Database(path, { readonly: true });
}
function totals(db: Database) {
  const result = Object.fromEntries([...tables].map((t) => [t, 0])) as Record<
    string,
    number
  >;
  for (const [archive, rows, done, size, offset] of db
    .query("SELECT archive,rows,done,size,offset FROM _cnpj_import")
    .values() as [string, number, number, number, number][]) {
    if (done !== 1 || offset !== size || rows < 0)
      throw new Error(`Incomplete import: ${archive}`);
    const table = archive.toLowerCase().replace(/\d*\.zip$/, "");
    result[table] += rows;
  }
  const transformed = db
    .query("SELECT removed FROM _cnpj_transform WHERE version=4")
    .get() as { removed: number } | null;
  if (transformed) result.empresas -= transformed.removed;
  const establishments = db
    .query("SELECT removed FROM _cnpj_transform WHERE version=5")
    .get() as { removed: number } | null;
  if (establishments) result.estabelecimentos -= establishments.removed;
  return result;
}
async function checkBaselineCounts(
  dir: string,
  expected: Record<string, number>,
) {
  for (const table of tables) {
    const path = join(dir, `${table}.sqlite`);
    let count = await indexedRowCount(path, table as keyof typeof layouts);
    if (count === undefined) {
      using db = open(path);
      count = db
        .query<{ n: number }, []>(`SELECT count(*) n FROM ${table}`)
        .get()!.n;
    }
    if (count !== expected[table])
      throw new Error(`Baseline count mismatch: ${table}`);
  }
}
async function listing(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return await response.text();
}
function links(html: string) {
  return [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]);
}
async function release(month: string) {
  const path = join(stateDir, `${month}.release.json`);
  const saved = await readJson<{ url: string; files: string[] }>(path);
  if (saved) return saved;
  const days = links(await listing(`${mirror}/`))
    .filter((x) => new RegExp(`^${month}-[0-9]{2}/$`).test(x))
    .sort();
  if (!days.length) throw new Error(`No mirror release for ${month}`);
  const url = `${mirror}/${days.at(-1)}`;
  const files = links(await listing(url))
    .filter((x) => /^[A-Za-z]+\d*\.zip$/i.test(x))
    .sort();
  const names = new Set(
    files.map((f) => f.toLowerCase().replace(/\d*\.zip$/, "")),
  );
  if (names.size !== tables.size || [...tables].some((t) => !names.has(t)))
    throw new Error(`Incomplete or unknown CNPJ categories at ${url}`);
  const value = { url, files };
  await saveJson(path, value);
  return value;
}
async function downloadAll(
  { url, files }: { url: string; files: string[] },
  dir: string,
) {
  const pending: string[] = [];
  await checkZips(files, async (name) => {
    const dest = join(dir, name);
    if (await goodZip(dest)) return;
    const part = dest + ".part";
    if (await goodZip(part)) {
      await rm(part + ".aria2", { force: true });
      await rename(part, dest);
    } else pending.push(name);
  });
  if (!pending.length) return;

  // One queue per release. Keep aria2's control files for interrupted transfers.
  const fetchBatch = (names: string[]) => {
    console.log(`Downloading ${names.length} ZIPs into ${dir}`);
    const input = names
      .map((name) => `${url}${name}\n  out=${name}.part\n`)
      .join("");
    run(
      [
        "aria2c",
        "--no-conf",
        "--input-file=-",
        `--max-concurrent-downloads=${downloadJobs}`,
        "--split=1",
        "--continue=true",
        "--auto-file-renaming=false",
        "--allow-overwrite=true",
        "--file-allocation=none",
        "--max-tries=4",
        "--retry-wait=2",
        "--connect-timeout=20",
        "--timeout=90",
      ],
      dir,
      input,
    );
  };
  fetchBatch(pending);
  await checkZips(pending, async (name) => {
    const dest = join(dir, name);
    const part = dest + ".part";
    console.log(`Checking ${name}`);
    if (!(await goodZip(part))) {
      // A resumed file can contain a stale prefix from a previous download.
      await rm(part, { force: true });
      fetchBatch([name]);
      if (!(await goodZip(part))) {
        await rm(part, { force: true });
        throw new Error(`ZIP integrity check failed: ${dest}`);
      }
    }
    await rename(part, dest);
  });
}
async function prepare(month: string, baseline = false) {
  Bun.env.CNPJ_MONTH = month;
  const dir = database(month),
    receipt = join(stateDir, `${month}.validated.json`);
  async function validateRoots(result: ValidationReceipt) {
    using db = await openSnapshot(dir, ["empresas", "estabelecimentos"]);
    const sql = await Bun.file(join(root, "lib/core/missing-order.sql")).text();
    const missing = db.query<{ cnpj_basico: number }, []>(sql).get();
    if (missing) {
      const root = String(missing.cnpj_basico).padStart(8, "0");
      const message = `${month}: raiz ${root} sem estabelecimento de ordem 0001`;
      // The archived December 2024 snapshot intentionally lacks partition 3.
      if (month !== "2024-12") throw new Error(message);
      console.warn(message + " (partição 3 ausente em 2024-12)");
      delete result.order0001;
    } else result.order0001 = true;
    await saveJson(receipt, result);
  }
  const importing = join(stateDir, `${month}.importing`);
  // Interrupted imports may have a premature receipt from an older transformer.
  const interrupted = await Bun.file(importing).exists();
  const verified = interrupted
    ? undefined
    : await readJson<ValidationReceipt>(receipt);
  const exists = await Promise.all(
    snapshotFiles(dir).map((p) => Bun.file(p).exists()),
  );
  const complete = exists.every(Boolean);
  if (
    verified &&
    complete &&
    Object.entries(await snapshotStamp(dir)).every(
      ([file, stamp]) =>
        JSON.stringify(verified.database[file]) === JSON.stringify(stamp),
    )
  ) {
    using db = open(join(dir, "_cnpj_import.sqlite"));
    const transformed = db
      .query("SELECT 1 FROM _cnpj_transform WHERE version=8")
      .get();
    if (transformed) {
      if (!verified.order0001) await validateRoots(verified);
      event("snapshot.reuse", { baseline });
      return verified;
    }
    run(["bun", join(tasks, "base/transformar.ts"), dir]);
    using updated = open(join(dir, "_cnpj_import.sqlite"));
    await checkBaselineCounts(dir, totals(updated));
    verified.database = await snapshotStamp(dir);
    await validateRoots(verified);
    return verified;
  }
  const inventory = await release(month);
  if (baseline && complete && !verified && !interrupted) {
    using ledger = open(join(dir, "_cnpj_import.sqlite"));
    const entries = ledger
      .query("SELECT archive,done,offset,size FROM _cnpj_import")
      .values() as [string, number, number, number][];
    if (
      entries.length === inventory.files.length &&
      entries.every(([, d, o, s]) => d === 1 && o === s)
    ) {
      const writer = new Database(join(dir, "_cnpj_import.sqlite"));
      try {
        for (const table of [...tables].sort())
          writer.exec(`ATTACH '${join(dir, `${table}.sqlite`)}' AS ${table}`);
        writer.exec(await Bun.file(join(root, "lib/import/indexes.sql")).text());
      } finally {
        writer.close();
      }
      run(["bun", join(tasks, "base/transformar.ts"), dir]);
      using checked = open(join(dir, "_cnpj_import.sqlite"));
      await checkBaselineCounts(dir, totals(checked));
      const done = { database: await snapshotStamp(dir), zips: {} };
      await validateRoots(done);
      return done;
    }
  }
  await Bun.write(importing, "");
  const zipDir = join(root, "tmp/zips", month);
  await mkdir(zipDir, { recursive: true });
  const extras = (await readdir(zipDir)).filter(
    (n) => n.toLowerCase().endsWith(".zip") && !inventory.files.includes(n),
  );
  if (extras.length)
    throw new Error(`Unexpected ZIPs in ${zipDir}: ${extras.join(", ")}`);
  const downloaded = phase("download.verify", {
    archives: inventory.files.length,
    jobs: Number(downloadJobs),
  });
  await downloadAll(inventory, zipDir);
  downloaded({
    bytes: inventory.files.reduce(
      (sum, name) => sum + Bun.file(join(zipDir, name)).size,
      0,
    ),
  });
  run(["bash", join(tasks, "base/importar"), zipDir, dir]);
  run(["bun", join(tasks, "base/validar.ts"), "--indexed-counts", zipDir, dir]);
  const out = {
    database: await snapshotStamp(dir),
    zips: keepZips
      ? {}
      : Object.fromEntries(
          await Promise.all(
            inventory.files.map(
              async (n) => [n, await stamp(join(zipDir, n))] as const,
            ),
          ),
        ),
  };
  await validateRoots(out);
  await rm(importing, { force: true });
  return out;
}
async function validateDiff(path: string, previous: string, current: string) {
  using diff = open(path);
  using old = open(join(database(previous), "_cnpj_import.sqlite"));
  using newer = open(join(database(current), "_cnpj_import.sqlite"));
  quickCheck(diff, path);
  const months = diff.query("SELECT anterior,atual FROM competencias").all();
  if (
    JSON.stringify(months) !==
    JSON.stringify([{ anterior: previous, atual: current }])
  )
    throw new Error(`Wrong months in ${path}`);
  const expected = totals(newer),
    actual = totals(old);
  for (const [table, op, n] of diff
    .query("SELECT tabela,operacao,quantidade FROM resumo")
    .values() as [string, string, number][]) {
    if (
      !tables.has(table) ||
      !["inclusao", "exclusao", "alteracao"].includes(op)
    )
      throw new Error("Unknown change in diff");
    actual[table] +=
      n * ({ inclusao: 1, exclusao: -1, alteracao: 0 }[op] as number);
  }
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error("Diff counts do not reconcile with snapshots");
}
async function cleanup(month: string, verified: ValidationReceipt) {
  for (const [name, original] of Object.entries(verified.zips ?? {})) {
    const path = join(root, "tmp/zips", month, name);
    if (await Bun.file(path).exists()) {
      if (JSON.stringify(await stamp(path)) !== JSON.stringify(original))
        throw new Error(`Archive changed since validation: ${path}`);
      await rm(path);
    }
  }
  if (Object.keys(verified.zips ?? {}).length)
    await saveJson(join(stateDir, `${month}.validated.json`), {
      ...verified,
      zips: {},
    });
}
async function monthly(month: string, prev: string) {
  const target = join(database(month), "diff.sqlite");
  const old = await prepare(prev, true),
    current = await prepare(month);
  // The diff can restore missing company bitmaps from the hash indexes.
  const receipt = join(stateDir, `${month}.diff.json`),
    saved = await readJson<DiffReceipt>(receipt);
  const sources = [old.database, current.database];
  const targetExists = await Bun.file(target).exists();
  if (!(
    targetExists &&
    saved &&
    JSON.stringify(saved.sources) === JSON.stringify(sources) &&
    JSON.stringify(saved.diff) === JSON.stringify(await stamp(target))
  )) {
    if (
      targetExists &&
      saved &&
      JSON.stringify(saved.sources) !== JSON.stringify(sources)
    )
      throw new Error(`Existing diff has different inputs: ${target}`);
    run(["bun", join(tasks, "mes/comparar.ts"), month]);
    const checked = phase("diff.validate", { bytes: Bun.file(target).size });
    await validateDiff(target, prev, month);
    checked();
    await saveJson(receipt, { sources, diff: await stamp(target) });
  }
  if (!keepZips) {
    const cleaned = phase("zip.cleanup");
    await cleanup(prev, old);
    await cleanup(month, current);
    cleaned();
  } else event("zip.keep");
  console.log(`Validated ${database(month)} and ${target}`);
}
if (args.includes("--help")) {
  console.log("Usage: mise run mes:processar YYYY-MM [--sem-publicar]");
  process.exit(0);
}
const keepZips = Bun.env.CNPJ_KEEP_ZIPS === "1";
const downloadJobs = Bun.env.CNPJ_DOWNLOAD_JOBS ?? "8";
if (!/^[1-9]\d*$/.test(downloadJobs) || Number(downloadJobs) > 2147483647)
  throw new Error(
    "CNPJ_DOWNLOAD_JOBS must be an integer between 1 and 2147483647",
  );
const locked = args[0] === "--locked";
const localOnly = !locked && args.includes("--sem-publicar");
const positional = (locked ? args.slice(1) : args).filter((arg) => arg !== "--sem-publicar");
const [month] = positional;
if (!month || positional.length !== 1 || args.length !== 1 + Number(locked) + Number(localOnly))
  throw new Error("Uso: mise run mes:processar YYYY-MM");
const prev = previousMonth(month);
if (locked) startTask("mes:processar", month);
await mkdir(stateDir, { recursive: true });
if (!locked) {
  Bun.env.CNPJ_RUN_ID ??= Bun.randomUUIDv7();
  // Timestamp the entire locked workflow, including shell and SQLite output.
  const child = spawn(
    "flock",
    [join(stateDir, "lock"), "bun", import.meta.path, "--locked", month],
    {
      env: {
        ...Bun.env,
        SQLITE_TMPDIR: Bun.env.SQLITE_TMPDIR ?? join(root, "data/sqlite"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (const [input, output] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ] as const) {
    createInterface({ input, crlfDelay: Infinity }).on("line", (line) => {
      const seconds = Math.floor(performance.now() / 1000);
      const elapsed = [
        Math.floor(seconds / 3600),
        Math.floor(seconds / 60) % 60,
        seconds % 60,
      ]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
      output.write(`[${elapsed}] ${line}\n`);
    });
  }
  const [code] = await once(child, "close");
  process.exitCode = code ?? 1;
  // The release task takes the same lock while packaging the validated files.
  if (code === 0 && !localOnly)
    run(["bash", join(tasks, "mes/publicar"), month]);
} else await monthly(month, prev);
