import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { symlink, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layouts } from "../lib/core/layout.ts";

test("Mise orienta a carga manual, consulta de raízes e arquivamento", async () => {
  const project = await mkdtemp(join(tmpdir(), "cnpj-tasks-"));
  const releaseLog = join(project, "release.jsonl");
  function run(task: string, ...args: string[]) {
    const result = Bun.spawnSync(["mise", "run", task, ...args], {
      cwd: project,
      env: { ...Bun.env, CNPJ_NATIVE_HASH: "0", CNPJ_LOG: "1", CNPJ_LOG_FILE: releaseLog },
    });
    if (result.exitCode) throw new Error(result.stderr.toString());
    return result.stdout.toString();
  }
  try {
    await symlink(
      join(import.meta.dir, "../node_modules"),
      join(project, "node_modules"),
      "dir",
    );
    for (const folder of ["mise-tasks", "lib"])
      await cp(join(import.meta.dir, "..", folder), join(project, folder), {
        recursive: true,
      });
    expect(run("ajuda")).toContain("base:importar");
    expect(run("monthly-cnpj", "--help")).toContain("mes:processar");
    const current = "2024-12";
    const status = () => run("mes:status", current);
    for (const month of ["2024-11", current]) {
      const zips = join(project, "tmp/zips", month);
      await mkdir(zips, { recursive: true });
      for (const [table, fields] of Object.entries(layouts)) {
        const line = fields
          .split(" ")
          .map((_, i) => (i ? "" : "00000001"))
          .join(";");
        await Bun.write(join(project, "data.csv"), line + "\n");
        const archive = Bun.spawnSync(
          ["zip", "-q", join(zips, table + ".zip"), "data.csv"],
          { cwd: project },
        );
        expect(archive.exitCode).toBe(0);
      }
      run("base:importar", zips);
      run("base:validar", "--full", zips);
    }
    expect(status()).toContain("mise run mes:comparar 2024-12");
    run("mes:comparar", current);
    expect(status()).toContain(
      "Diff: concluído (10/10 tabelas), sem validação mensal vigente",
    );
    run("raizes:exportar-txt", current);
    expect(
      await Bun.file(join(project, "data/exports/cnpj-basico-2024-12.txt")).text(),
    ).toBe("00000001\n");
    run("raizes:gerar-bitmap", current);
    expect(
      run("raizes:consultar", "data/sqlite/2024-12/cnpj.bitmap", "00000001"),
    ).toContain("PRESENTE");
    const releaseDir = run("mes:publicar", current, "--preparar").trim().split("\n").at(-1)!;
    const release = await Bun.file(join(releaseDir, "manifest.json")).json();
    expect(release.competencia).toBe(current);
    expect(release.diff_base).toBe("2024-11");
    expect(release.arquivos.find(({ file }: { file: string }) => file === "estabelecimentos.sqlite"))
      .toMatchObject({ rows: 1, nivel_zstd: 3, assets: [{ file: "estabelecimentos.sqlite.zst" }] });
    const fakeBin = join(project, "bin");
    await mkdir(fakeBin);
    await Bun.write(join(fakeBin, "gh"), `#!/usr/bin/env bash
case "$1 $2" in
  "repo view") echo '{"nameWithOwner":"test/cnpj"}' ;;
  "release view") echo '{"databaseId":1,"isDraft":true}' ;;
  "api --paginate") echo '[[]]' ;;
  "release upload") [[ ${"${!#}"} == */empresas.sqlite.zst ]] ;;
  *) exit 2 ;;
esac
`);
    const mock = Bun.spawnSync(["chmod", "+x", join(fakeBin, "gh")]);
    expect(mock.exitCode).toBe(0);
    const upload = Bun.spawnSync(["bun", join(project, "lib/release/release.ts"), current], {
      cwd: project,
      env: { ...Bun.env, PATH: fakeBin + ":" + Bun.env.PATH, CNPJ_NATIVE_HASH: "0",
        CNPJ_LOG: "1", CNPJ_LOG_FILE: releaseLog },
    });
    expect(upload.exitCode).toBe(1);
    const events = (await Bun.file(releaseLog).text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(events).toContainEqual(expect.objectContaining({
      stage: "release.compress", event: "end", file: "estabelecimentos.sqlite",
      compressionLevel: 3, elapsedMs: expect.any(Number),
    }));
    expect(events).toContainEqual(expect.objectContaining({
      stage: "release.upload", event: "end", file: "empresas.sqlite.zst", elapsedMs: expect.any(Number),
    }));
    expect(events).toContainEqual(expect.objectContaining({
      stage: "release.upload", event: "error", file: "estabelecimentos.sqlite.zst", elapsedMs: expect.any(Number),
    }));
    {
      using db = new Database(
        join(project, "data/sqlite/2024-12/_cnpj_import.sqlite"),
      );
      db.exec(
        "UPDATE _cnpj_import SET archive='Estabelecimentos3.zip',member='F.K03200Y3.D41012.ESTABELE' WHERE archive='estabelecimentos.zip'",
      );
    }
    expect(status()).toContain("D41012");
    expect(run("mes:status", "2025-01")).toContain("D41012");
    run("mes:compactar", current);
    expect(status()).toContain("Competência arquivada");
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}, 30000);
