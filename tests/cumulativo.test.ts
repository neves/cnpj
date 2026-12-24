import { $ } from "bun";
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { chmod, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createDiffSchema } from "../lib/history/diff.ts";
import { createHistory, historyTables } from "../lib/history/historico.ts";
import { largeTables, openLargeHistory } from "../lib/history/historico-grande.ts";

test("publica cinco históricos com dois meses pendentes e três partes de estabelecimentos", async () => {
  const dir = await mkdtemp(tmpdir() + "/cnpj-fixture-");
  try {
    const entries = [];
    const hash = async (path: string) =>
      (await $`sha256sum ${path}`.text()).slice(0, 64);
    for (const large of [undefined, ...largeTables]) {
      const file = large ? large + "_historico.sqlite" : "historico.sqlite";
      const path = dir + "/" + file;
      const db = large ? openLargeHistory(path, large) : new Database(path);
      if (!large) createHistory(db);
      const tabelas: Record<string, unknown> = {};
      for (const table of large ? [large] : historyTables) {
        db.exec(
          `INSERT INTO competencias VALUES ('2026-10','2026-11','${table}','teste'${
            large ? ",'completa',0,0,0" : ""
          })`,
        );
        tabelas[table] = {
          exclusoes: 0,
          inclusoes: 0,
          alteracoes: 0,
          eventos: 0,
        };
      }
      db.close();
      entries.push({
        file,
        sha256: await hash(path),
        tabelas,
        assets: [{ file: large ? file + ".zst" : file }],
      });
      if (large) await $`zstd -q --rm ${path}`;
    }
    await Bun.write(
      dir + "/manifest.json",
      JSON.stringify({
        inicio: "2026-10",
        fim: "2026-11",
        comparacoes_mensais: 1,
        arquivos: entries,
      }),
    );
    for (
      const [prev, month] of [["2026-11", "2026-12"], ["2026-12", "2027-01"]]
    ) {
      for (const table of [...largeTables, ...historyTables]) {
        using db = new Database(
          dir + `/diff-${table}-${prev}--${month}.sqlite`,
        );
        db.exec(
          `CREATE TABLE competencias(anterior,atual); INSERT INTO competencias VALUES ('${prev}','${month}')`,
        );
        createDiffSchema(db, [table]);
        if (table === "paises") {
          db.exec(
            "INSERT INTO paises(codigo,descricao,mudanca_id,evento) VALUES(1,'Brasil',1,1)",
          );
        }
      }
    }
    const assets = await Promise.all((await readdir(dir)).map(async (name) => ({
      name,
      state: "uploaded",
      digest: "sha256:" + await hash(dir + "/" + name),
    })));
    await Bun.write(
      dir + "/api.json",
      JSON.stringify([
        ["cnpj-historico-2026-11", "cnpj-2026-12", "cnpj-2027-01"].map(
          (tag_name) => ({ tag_name, assets }),
        ),
      ]),
    );
    await Bun.write(
      dir + "/gh",
      `#!/bin/bash
set -eu
case "$1 $2" in
  "api --paginate") cat "$FIXTURE/api.json";;
  "release download") cp "$FIXTURE/$5" "$7";;
  "release create") mkdir "$FIXTURE/out";;
  "release upload") shift 3; for f in "$@"; do [[ $f == --clobber ]] || cp "$f" "$FIXTURE/out/"; done;;
  "release view") cd "$FIXTURE/out"; sha256sum * | jq -Rn '{assets:[inputs|split("  ")|{name:.[1],digest:("sha256:"+.[0])}]}';;
  "release edit") touch "$FIXTURE/done";;
  *) exit 1;;
esac`,
    );
    await chmod(dir + "/gh", 0o755);
    await $`bun .github/cumulativo.ts 2027-01`.env({
      ...process.env,
      PATH: dir + ":" + process.env.PATH,
      FIXTURE: dir,
      GITHUB_REPOSITORY: "test/test",
      GITHUB_SHA: "test",
      GH_TOKEN: "fake",
    }).quiet();
    expect(await Bun.file(dir + "/done").exists()).toBe(true);
    const manifest = await Bun.file(dir + "/out/manifest.json").json();
    expect(manifest.comparacoes_mensais).toBe(3);
    expect(manifest.arquivos[0].tabelas.paises.eventos).toBe(2);
    expect(manifest.arquivos.at(-1).assets).toHaveLength(3);
    await $`sha256sum -c SHA256SUMS`.cwd(dir + "/out").quiet();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
