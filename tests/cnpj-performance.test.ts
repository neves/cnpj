import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tasks = join(import.meta.dir, "../mise-tasks");
const nativeAvailable =
  Bun.which("cc") &&
  !Bun.spawnSync(
    ["cc", "-x", "c", "-", "-lsqlite3", "-lzip", "-o", "/dev/null"],
    {
      stdin: Buffer.from(
        "#include <zip.h>\n#include <sqlite3.h>\nint main(void){return 0;}",
      ),
    },
  ).exitCode;

test("LogTape preserves CLI output, redacts lookup values and supports disabling all writes", async () => {
  const temp = await mkdtemp(join(tmpdir(), "cnpj-log-"));
  try {
    const file = join(temp, "events.jsonl");
    const bitmap = join(temp, "cnpj.bitmap");
    await Bun.write(bitmap, new Uint8Array(12500000));
    const run = (log: string) =>
      Bun.spawnSync(
        ["bun", join(tasks, "raizes/consultar.ts"), bitmap, "98765432"],
        {
          env: { ...Bun.env, CNPJ_LOG_FILE: file, CNPJ_LOG: log },
        },
      );
    const off = run("0");
    expect(await Bun.file(file).exists()).toBe(false);
    const on = run("1");
    expect(on.exitCode).toBe(1);
    expect(on.stdout.toString()).toBe(off.stdout.toString());
    expect(on.stderr.toString()).toBe("");
    const json = await Bun.file(file).text();
    expect(json).not.toContain("98765432");
    const events = json
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events.map((e) => e.stage)).toEqual([
      "task",
      "bitmap.read",
      "bitmap.read",
      "task",
    ]);
    expect(events[2].bytes).toBe(12500000);
    expect(events.at(-1).exitCode).toBe(1);
    expect(events.at(-1).event).toBe("end");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test.skipIf(!nativeAvailable)(
  "native workers preserve order and Latin-1 across blocks, reject incomplete CSV and roll back a whole ZIP",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "cnpj-native-"));
    const src = join(root, "src"),
      dest = join(root, "db"),
      file = join(root, "perf.jsonl");
    try {
      await mkdir(src);
      async function archive(name: string, data: string) {
        await Bun.write(join(root, "data.csv"), Buffer.from(data, "latin1"));
        expect(
          Bun.spawnSync(["zip", "-q", join(src, name + ".zip"), "data.csv"], {
            cwd: root,
          }).exitCode,
        ).toBe(0);
      }
      const long = "a".repeat(131066);
      await archive("Cnaes0", `"1";"${long}""ação;\ncontinua"\r\n`);
      await archive("Cnaes1", '2;"última\0\0\0\0"');
      await archive("Municipios", "3;cidade\n");
      const run = () =>
        Bun.spawnSync(["bash", join(tasks, "base/importar"), src, dest], {
          env: {
            ...Bun.env,
            CNPJ_LOG: "1",
            CNPJ_LOG_FILE: file,
            CNPJ_NATIVE_IMPORT: "1",
            CNPJ_IMPORT_JOBS: "2",
            CNPJ_NATIVE_HASH: "0",
          },
        });
      expect(run().exitCode).toBe(0);
      const events = (await Bun.file(file).text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
      expect(new Set(events.map((e) => e.run)).size).toBe(1);
      const imported = events.filter(
        (e) => e.stage === "archive.import" && e.event === "end",
      );
      expect(imported).toHaveLength(3);
      expect(imported.map((e) => e.paddingBytes).sort()).toEqual([0, 0, 4]);
      expect(
        imported.every(
          (e) => e.rows === 1 && e.childCpuMs >= 0 && e.bytesPerSec > 0,
        ),
      ).toBe(true);
      expect(new Set(imported.map((e) => e.workerId)).size).toBe(2);
      expect(await Bun.file(file).text()).not.toContain("continua");
      {
        using db = new Database(join(dest, "cnaes.sqlite"), { readonly: true });
        expect(db.query("select * from cnaes order by rowid").values()).toEqual(
          [
            [1, long + '"ação;\ncontinua'],
            [2, "última"],
          ],
        );
      }
      expect(run().exitCode).toBe(0);
      expect(
        (await Bun.file(file).text()).match(/"archive.skip"/g),
      ).toHaveLength(3);

      await rm(dest, { recursive: true });
      await archive("Cnaes2", '3;valid\n4;"truncated');
      const bad = run();
      expect(bad.exitCode).not.toBe(0);
      expect(bad.stderr.toString()).toContain("Incomplete CSV");
      using ledger = new Database(join(dest, "_cnpj_import.sqlite"), {
        readonly: true,
      });
      expect(
        ledger
          .query(
            "select rows,done,offset from _cnpj_import where archive='Cnaes2.zip'",
          )
          .values(),
      ).toEqual([[0, 0, 0]]);
      using db = new Database(join(dest, "cnaes.sqlite"), { readonly: true });
      expect(db.query("select count(*) from cnaes").values()).toEqual([[2]]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15000,
);
