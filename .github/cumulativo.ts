import { $ } from "bun";
import { constants, Database } from "bun:sqlite";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendDiff, historyTables } from "../lib/history/historico.ts";
import {
  appendLargeDiff,
  type LargeTable,
  largeTables,
} from "../lib/history/historico-grande.ts";
import { previousMonth } from "../lib/core/month.ts";
import { listReleases, nextMonth, type Release } from "./rotina.ts";

type Asset = { file: string; bytes: number; sha256: string };
type Entry = Asset & { assets: Asset[]; tabelas: Record<string, Counts> };
type Counts = {
  exclusoes: number;
  inclusoes: number;
  alteracoes: number;
  eventos: number;
};
type Manifest = {
  fim: string;
  inicio: string;
  comparacoes_mensais: number;
  arquivos: Entry[];
};

async function digest(path: string) {
  return (await $`sha256sum ${path}`.text()).slice(0, 64);
}

async function download(release: Release, name: string) {
  const asset = release.assets.find((a) =>
    a.name === name && a.state === "uploaded"
  );
  if (!asset || !/^[\w.-]+$/.test(name)) {
    throw new Error("Anexo ausente ou inválido: " + name);
  }
  await $`gh release download ${release.tag_name} -p ${name} -O ${name}`;
  if ("sha256:" + await digest(name) !== asset.digest) {
    throw new Error("SHA-256 divergente: " + name);
  }
}

async function update(
  db: Database,
  entry: Entry,
  month: string,
  release: Release,
  large?: LargeTable,
) {
  const previous = previousMonth(month);
  for (const table of large ? [large] : historyTables) {
    const last =
      db.query("SELECT max(atual) FROM competencias WHERE tabela=?").values(
        table,
      )[0][0];
    if (last !== previous) throw new Error("Histórico descontínuo: " + table);
    const name = `diff-${table}-${previous}--${month}.sqlite`;
    await download(release, name);
    if (large) {
      appendLargeDiff(db, large, month, name, name);
    } else {
      appendDiff(db, month, name, name, table as typeof historyTables[number]);
    }
    await rm(name);
    const [removed, added, changed, events] = db.query(
      `SELECT count(*) FILTER(WHERE evento=0), count(*) FILTER(WHERE evento=1),
       count(*) FILTER(WHERE evento=2), count(*) FROM ${table}_historico WHERE mes=?`,
    ).values(month)[0] as number[];
    const counts = entry.tabelas[table];
    counts.exclusoes += removed;
    counts.inclusoes += added;
    counts.alteracoes += changed;
    counts.eventos += events;
  }
}

async function pack(path: string, large?: LargeTable) {
  if (!large) return [path];
  const packed = path + ".zst";
  await $`zstd -q -6 -T2 --rm ${path}`;
  const pieces = Math.max(
    large === "estabelecimentos" ? 3 : 1,
    Math.ceil(Bun.file(packed).size / 2_000_000_000),
  );
  if (pieces === 1) return [packed];
  await $`split -n ${pieces} -d -a 3 ${packed} part`;
  await rm(packed);
  const names = [];
  for (let i = 0; i < pieces; i++) {
    const name = packed + `.part${i + 1}of${pieces}`;
    await rename("part" + String(i).padStart(3, "0"), name);
    names.push(name);
  }
  return names;
}

async function build(base: Release, months: Release[]) {
  await download(base, "manifest.json");
  const manifest: Manifest = await Bun.file("manifest.json").json();
  if (
    base.tag_name !== "cnpj-historico-" + manifest.fim ||
    manifest.arquivos.length !== 5
  ) {
    throw new Error("Manifesto de histórico inválido");
  }
  for (const large of [undefined, ...largeTables]) {
    const path = large ? large + "_historico.sqlite" : "historico.sqlite";
    const entry = manifest.arquivos.find((f) => f.file === path)!;
    const names = entry.assets.map((a) => a.file);
    for (const name of names) await download(base, name);
    if (large) {
      await $`cat ${names} | zstd -dq -o ${path}`;
      for (const name of names) await rm(name);
    }
    if (await digest(path) !== entry.sha256) {
      throw new Error("Histórico inválido: " + path);
    }
    using db = new Database(
      path,
      constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_URI,
    );
    db.exec("PRAGMA foreign_keys=ON; PRAGMA cache_size=-98304");
    for (const release of months) {
      console.log(path, release.tag_name);
      await update(db, entry, release.tag_name.slice(5), release, large);
    }
    if (db.query("PRAGMA quick_check").values().flat().join() !== "ok") {
      throw new Error("Falha de integridade: " + path);
    }
    db.close();
    entry.sha256 = await digest(path);
    entry.bytes = Bun.file(path).size;
    entry.assets = [];
    for (const file of await pack(path, large)) {
      entry.assets.push({
        file,
        bytes: Bun.file(file).size,
        sha256: await digest(file),
      });
    }
  }
  manifest.fim = months.at(-1)!.tag_name.slice(5);
  manifest.comparacoes_mensais += months.length;
  await Bun.write("manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  const assets = manifest.arquivos.flatMap((f) => f.assets);
  const sums = assets.map((a) => a.sha256 + "  " + a.file);
  sums.push(await digest("manifest.json") + "  manifest.json");
  await Bun.write("SHA256SUMS", sums.join("\n") + "\n");
  return [...assets.map((a) => a.file), "manifest.json", "SHA256SUMS"];
}

async function publish(month: string) {
  previousMonth(month);
  const releases = await listReleases();
  const published = new Map(
    releases.filter((r) => !r.draft).map((r) => [r.tag_name, r]),
  );
  const tag = "cnpj-historico-" + month;
  if (published.has(tag)) return console.log("Já publicado:", tag);
  const base = [...published.keys()].filter((s) =>
    /^cnpj-historico-\d{4}-(0[1-9]|1[0-2])$/.test(s) && s < tag
  ).sort().at(-1);
  if (!base) throw new Error("Histórico anterior ausente");
  const months = [];
  for (let m = nextMonth(base.slice(-7)); m <= month; m = nextMonth(m)) {
    const release = published.get("cnpj-" + m);
    if (!release) throw new Error("Release ausente: " + m);
    months.push(release);
  }
  const notes = "Histórico cumulativo do CNPJ até " + month +
    ". Consulte manifest.json para cobertura e ordem das partes.";
  const draft = releases.find((r) => r.tag_name === tag);
  if (draft && draft.body !== notes) {
    throw new Error("Rascunho externo: " + tag);
  }
  const files = await build(published.get(base)!, months);
  if (!draft) {
    const title = "CNPJ — Histórico até " + month;
    const sha = process.env.GITHUB_SHA!;
    await $`gh release create ${tag} --draft --latest=false --target ${sha} --title ${title} --notes ${notes}`;
  }
  await $`gh release upload ${tag} ${files} --clobber`;
  const { assets } = await $`gh release view ${tag} --json assets`.json();
  for (const file of files) {
    const hash = "sha256:" + await digest(file);
    if (
      !assets.some((a: Release["assets"][number]) =>
        a.name === file && a.digest === hash
      )
    ) {
      throw new Error("Falha na publicação: " + file);
    }
  }
  await $`gh release edit ${tag} --draft=false --latest=false`;
}

if (import.meta.main) {
  const dir = await mkdtemp(join(tmpdir(), "cnpj-historico-"));
  process.env.GH_REPO = process.env.GITHUB_REPOSITORY!;
  try {
    $.cwd(dir).env(process.env);
    process.chdir(dir);
    await publish(Bun.argv[2]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
