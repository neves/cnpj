import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { symlink, cp, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { snapshotStamp } from "../lib/core/month.ts";
import { Database } from "bun:sqlite";

const root = join(import.meta.dir, "..");
test("monthly workflow resumes through diff validation and cleanup", async () => {
  const temp = await mkdtemp(join(tmpdir(), "cnpj-monthly-"));
  const project = join(temp, "project");
  const mirror = join(temp, "mirror");
  const widths: Record<string, number> = {
    Cnaes: 2,
    Empresas0: 7,
    Estabelecimentos0: 30,
    Motivos: 2,
    Municipios: 2,
    Naturezas: 2,
    Paises: 2,
    Qualificacoes: 2,
    Simples: 7,
    Socios0: 11,
  };
  let server: ReturnType<typeof Bun.serve> | undefined;
  try {
    await mkdir(project);
    await symlink(
      join(import.meta.dir, "../node_modules"),
      join(project, "node_modules"),
      "dir",
    );
    for (const folder of ["mise-tasks", "lib"])
      await cp(join(root, folder), join(project, folder), { recursive: true });
    await Bun.write(join(project, "mise-tasks/mes/publicar"), `#!/usr/bin/env bash
set -eu
test -f "data/sqlite/.monthly/$1.diff.json"
test -z "$(find "tmp/zips/$1" -name '*.zip' -print -quit)"
printf 'Publicando %s\n' "$1"
`);
    function status() {
      const result = Bun.spawnSync([
        "bun",
        join(project, "mise-tasks/mes/status.ts"),
        "2024-01",
      ]);
      if (result.exitCode) throw new Error(result.stderr.toString());
      return result.stdout.toString();
    }
    expect(status()).toContain("mise run mes:processar 2024-01");
    expect(readdirSync(project).sort()).toEqual([
      "lib",
      "mise-tasks",
      "node_modules",
    ]);
    for (const month of ["2023-12", "2024-01"]) {
      const release = join(mirror, `${month}-15`);
      await mkdir(release, { recursive: true });
      for (const [category, width] of Object.entries(widths)) {
        const work = await mkdtemp(join(temp, "csv-"));
        await writeFile(
          join(work, "data.csv"),
          (
            [...Array(width)]
              .map((_, i) => {
                if (i === 0) return "01";
                if (category === "Estabelecimentos0")
                  return i === 1 ? "0001" : i === 2 ? month.slice(-2) : "";
                return i === 1 ? month : "";
              })
              .join(";") + "\n"
          ).repeat(
            category === "Estabelecimentos0" && month === "2024-01" ? 2 : 1,
          ),
        );
        const archive = join(release, `${category}.zip`);
        const result = Bun.spawnSync(["zip", "-q", archive, "data.csv"], {
          cwd: work,
        });
        if (result.exitCode !== 0) throw new Error(result.stderr.toString());
        await rm(work, { recursive: true, force: true });
      }
    }
    let active = 0;
    let peak = 0;
    let corrupt = true;
    const requests: string[] = [];
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        const pathname = new URL(req.url).pathname;
        const path = join(mirror, decodeURIComponent(pathname));
        if (pathname.endsWith("/")) {
          const names = readdirSync(path);
          return new Response(
            `<html>${names.map((n) => `<a href="${n}${n.includes(".") ? "" : "/"}">${n}</a>`).join("")}</html>`,
            { headers: { "content-type": "text/html" } },
          );
        }
        requests.push(pathname);
        peak = Math.max(peak, ++active);
        await Bun.sleep(20);
        active--;
        if (corrupt && pathname.endsWith("/Socios0.zip"))
          return new Response("broken ZIP");
        return new Response(Bun.file(path));
      },
    });
    const cache = join(project, "tmp/zips/2024-01");
    await mkdir(cache, { recursive: true });
    const partial = await Bun.file(
      join(mirror, "2024-01-15/Cnaes.zip"),
    ).arrayBuffer();
    await writeFile(
      join(cache, "Cnaes.zip.part"),
      new Uint8Array(partial).subarray(0, 32),
    );
    const env: Record<string, string | undefined> = {
      ...Bun.env,
      CNPJ_MIRROR_URL: `http://localhost:${server.port}`,
    };
    delete env.CNPJ_DOWNLOAD_JOBS;
    const runMonth = async (jobs?: string, localOnly = false) => {
      const child = Bun.spawn(
        ["bun", join(project, "mise-tasks/mes/processar.ts"), "2024-01", ...(localOnly ? ["--sem-publicar"] : [])],
        {
          cwd: project,
          env: jobs === undefined ? env : { ...env, CNPJ_DOWNLOAD_JOBS: jobs },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const [exitCode, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      return { exitCode, stdout, stderr };
    };
    const target = join(project, "data/sqlite/2024-01/diff.sqlite");
    await mkdir(join(project, "data/sqlite/2024-01"), { recursive: true });
    await writeFile(target, "broken");
    expect(status()).toContain("erro de leitura de diff.sqlite");
    const checker = join(project, "mise-tasks/base/validar.ts");
    const original = await Bun.file(checker).text();
    const state = join(project, "data/sqlite/.monthly");
    const receipt = Bun.file(join(state, "2023-12.validated.json"));
    const importing = join(state, "2023-12.importing");
    const badJobs = await runMonth("0");
    expect(badJobs.exitCode).not.toBe(0);
    expect(badJobs.stderr).toContain("CNPJ_DOWNLOAD_JOBS");
    expect(requests).toHaveLength(0);
    const invalid = await runMonth();
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain("ZIP integrity check failed");
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(8);
    const baseline = join(project, "data/sqlite/2023-12/_cnpj_import.sqlite");
    expect(await Bun.file(baseline).exists()).toBe(false);
    corrupt = false;
    requests.length = 0;
    await Bun.write(checker, 'throw new Error("forced validation failure")');
    const rejected = await runMonth();
    expect(rejected.exitCode).not.toBe(0);
    expect(rejected.stdout).not.toContain("Publicando");
    expect(requests).toEqual(["/2023-12-15/Socios0.zip"]);
    expect(rejected.stderr).toContain("forced validation failure");
    expect(rejected.stdout).toMatch(
      /^\[\d+:\d{2}:\d{2}\] Building empresas.sqlite$/m,
    );
    expect(rejected.stdout).not.toContain("Vacuuming");
    expect(rejected.stderr).toMatch(/^\[\d+:\d{2}:\d{2}\] /);
    expect(await receipt.exists()).toBe(false);
    expect(await Bun.file(importing).exists()).toBe(true);
    await Bun.write(checker, original);
    peak = 0;
    const failed = await runMonth("2");
    expect(peak).toBe(2);
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr.toString()).toContain("not a database");
    expect(
      (await Array.fromAsync(new Bun.Glob("*.zip").scan(cache))).length,
    ).toBe(10);
    expect(
      (
        await Array.fromAsync(
          new Bun.Glob("*/*.sqlite").scan(join(project, "data/sqlite")),
        )
      ).length,
    ).toBe(23);
    expect(await receipt.exists()).toBe(true);
    expect(await Bun.file(importing).exists()).toBe(false);
    // Older imports could leave a matching receipt alongside an unfinished marker.
    await Bun.write(importing, "");
    await Bun.write(checker, 'throw new Error("forced validation failure")');
    expect((await runMonth()).stderr).toContain("forced validation failure");
    await Bun.write(checker, original);
    server.stop();
    server = undefined;
    await rm(target);
    expect(status()).toContain("mise run mes:processar 2024-01");
    const result = await runMonth();
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("via hash index");
    expect(result.stdout).toContain("Publicando 2024-01");
    expect(
      result.stdout
        .split("\n")
        .map((line) => line.replace(/^\[\d+:\d{2}:\d{2}\] /, ""))
        .filter((line) => line.startsWith("quick_check:")),
    ).toEqual([`quick_check: ${target}`]);
    expect(result.exitCode).toBe(0);
    expect(await Bun.file(importing).exists()).toBe(false);
    const report = status();
    expect(report).toContain("Base anterior (2023-12): importada");
    expect(report).toContain("Validação mensal: confirmada");
    expect(report).toContain("Diff: concluído (10/10 tabelas), validado");
    expect(report).toContain("Índice SQL de sócios: presente");
    expect(report).toContain("Bitmap: presente");
    expect(report).not.toContain("mise run");
    using diff = new Database(target, { readonly: true });
    expect(diff.query("select count(*) n from diff_progresso").get()).toEqual({
      n: 10,
    });
    expect(diff.query("select sum(quantidade) n from resumo").get()).toEqual({
      n: 12,
    });
    for (const month of ["2023-12", "2024-01"]) {
      let indexCount = 0;
      for (const path of new Bun.Glob("*.sqlite").scanSync(
        join(project, "data/sqlite", month),
      )) {
        if (path === "diff.sqlite") continue;
        using db = new Database(join(project, "data/sqlite", month, path), {
          readonly: true,
        });
        expect(
          db
            .query(
              "select name from sqlite_schema where type='table' and name not in ('_cnpj_transform','_cnpj_removed','_cnpj_storage','_cnpj_estabelecimentos_removed','_cnpj_numeric_excluded')",
            )
            .all(),
        ).toEqual([{ name: path.replace(/\.sqlite$/, "") }]);
        indexCount += (
          db
            .query(
              "select count(*) n from sqlite_schema where name like 'idx_%'",
            )
            .get() as { n: number }
        ).n;
      }
      expect(indexCount).toBe(1);
      expect(
        (
          await Array.fromAsync(
            new Bun.Glob("*.zip*").scan(join(project, "tmp/zips", month)),
          )
        ).length,
      ).toBe(0);
    }
    const partialDb = new Database(target);
    partialDb.exec(
      "delete from diff_progresso where tabela <> 'empresas'; delete from cnaes; delete from estabelecimentos; delete from motivos; delete from municipios; delete from naturezas; delete from paises; delete from qualificacoes; delete from simples; delete from socios; create trigger stop before insert on socios begin select raise(abort,'injected interruption'); end;",
    );
    const interrupted = await runMonth();
    expect(interrupted.exitCode).not.toBe(0);
    expect(status()).toContain("Diff: parcial");
    expect(status()).toContain("mise run mes:processar 2024-01");
    expect(await Bun.file(target).exists()).toBe(true);
    const completed = partialDb
      .query<{ tabela: string }, []>("select tabela from diff_progresso")
      .all()
      .map((row) => row.tabela);
    expect(completed).toContain("estabelecimentos");
    expect(completed).not.toContain("socios");
    partialDb.exec("drop trigger stop");
    partialDb.close();
    const resumed = await runMonth();
    expect(resumed.exitCode).toBe(0);
    expect(resumed.stdout.toString()).not.toContain("Comparando empresas");
    using finished = new Database(target, { readonly: true });
    expect(
      finished.query("select sum(quantidade) n from resumo").get(),
    ).toEqual({
      n: 12,
    });
    const before = (await Bun.file(target).stat()).mtimeMs;
    const dir = join(project, "data/sqlite/2024-01");
    const manifest = Bun.file(join(dir, "_cnpj_import.sqlite"));
    const stamp = (await manifest.stat()).mtimeMs;
    const digest = Bun.CryptoHasher.hash(
      "sha256",
      await manifest.bytes(),
      "hex",
    );
    const repeated = Bun.spawnSync([
      "bun",
      join(project, "mise-tasks/base/transformar.ts"),
      dir,
    ]);
    expect(repeated.exitCode).toBe(0);
    expect((await manifest.stat()).mtimeMs).toBe(stamp);
    expect(Bun.CryptoHasher.hash("sha256", await manifest.bytes(), "hex")).toBe(
      digest,
    );
    expect((await runMonth()).exitCode).toBe(0);
    const local = await runMonth(undefined, true);
    expect(local.exitCode).toBe(0);
    expect(local.stdout).not.toContain("Publicando");
    expect((await Bun.file(target).stat()).mtimeMs).toBe(before);
    const check = () =>
      Bun.spawnSync([
        "bun",
        join(project, "mise-tasks/base/integridade.ts"),
        "2024-01",
      ]);
    const good = check();
    expect(good.exitCode).toBe(0);
    expect(good.stdout.toString().match(/quick_check:/g)).toHaveLength(11);
    expect(good.stdout.toString()).not.toContain("diff.sqlite");
    // A legacy receipt must not bypass the new check on a resumed build.
    const currentReceipt = Bun.file(join(state, "2024-01.validated.json"));
    const saved = await currentReceipt.json();
    expect(saved.order0001).toBe(true);
    {
      using db = new Database(join(dir, "estabelecimentos.sqlite"));
      db.exec("UPDATE estabelecimentos SET cnpj_ordem = 2");
    }
    await Bun.write(currentReceipt, JSON.stringify({
      database: await snapshotStamp(dir), zips: {},
    }));
    const missing = await runMonth();
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain("sem estabelecimento de ordem 0001");
    expect(missing.stdout).not.toContain("Publicando");
    // Offset 36 in the SQLite header stores the number of free pages.
    const companies = join(dir, "empresas.sqlite");
    const bytes = Buffer.from(await Bun.file(companies).bytes());
    bytes.writeUInt32BE(bytes.readUInt32BE(36) + 1, 36);
    await Bun.write(companies, bytes);
    expect(status()).toContain("origens alteradas");
    const bad = check();
    expect(bad.exitCode).not.toBe(0);
    expect(bad.stderr.toString()).toContain(companies);
    expect(bad.stderr.toString()).toContain("Freelist");
  } finally {
    server?.stop();
    await rm(temp, { recursive: true, force: true });
  }
}, 30_000);
