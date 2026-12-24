import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function fixture(run: (root: string, src: string, dest: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "cnpj-compress-"));
  const src = join(root, "data/sqlite/2023-09");
  try {
    await symlink(join(import.meta.dir,"../lib"),join(root,"lib"),"dir");
    await mkdir(join(src, ".diff-index"), { recursive: true });
    await mkdir(join(root, "mise-tasks/mes"), { recursive: true });
    await copyFile(join(import.meta.dir, "../mise-tasks/mes/compactar"), join(root, "mise-tasks/mes/compactar"));
    await writeFile(join(src, "empresas.sqlite"), "empresa".repeat(1000));
    await run(root, src, join(root, "data/sqlite/compressed/2023-09"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function compress(root: string, path = Bun.env.PATH, level?: string) {
  return Bun.spawnSync(["bash", "mise-tasks/mes/compactar", "2023-09"], {
    cwd: root, env: { ...Bun.env, PATH: path, CNPJ_ZSTD_LEVEL: level },
  });
}

test("archives each file, including hidden paths, before removing the month", () =>
  fixture(async (root, src, dest) => {
    await writeFile(join(src, ".diff-index/a b.sqlite"), "index");
    await writeFile(join(src, "empty"), "");
    const result = compress(root);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("Zstd level 12");
    expect(result.stdout.toString()).toContain("Verified 3 files");
    expect(result.stdout.toString()).toContain("% saved");
    expect(await readdir(join(root, "data/sqlite"))).not.toContain("2023-09");
    for (const [file, expected] of [
      ["empresas.sqlite", "empresa".repeat(1000)],
      [".diff-index/a b.sqlite", "index"],
      ["empty", ""],
    ]) {
      const decoded = Bun.spawnSync(["zstd", "-dc", join(dest, file + ".zst")]);
      expect(decoded.exitCode).toBe(0);
      expect(decoded.stdout.toString()).toBe(expected);
    }
  }));

test("refuses symlinks and existing destinations", () =>
  fixture(async (root, src, dest) => {
    await symlink("empresas.sqlite", join(src, "link"));
    expect(compress(root).exitCode).not.toBe(0);
    await rm(join(src, "link"));
    await mkdir(dest, { recursive: true });
    expect(compress(root).exitCode).not.toBe(0);
    expect(await readdir(dest)).toEqual([]);
    expect(await Bun.file(join(src, "empresas.sqlite")).exists()).toBe(true);
  }));

test("failed verification preserves originals and cleans up staging", () =>
  fixture(async (root, src) => {
    const zstd = Bun.which("zstd");
    await writeFile(join(root, "zstd"), `#!/bin/bash
if [[ $1 == -qdc ]]; then echo corrupt; exit 0; fi
exec "${zstd}" "$@"
`, { mode: 0o755 });
    const result = compress(root, root + ":" + Bun.env.PATH);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.toString()).toContain("Verifying");
    expect(await readdir(join(root, "data/sqlite/compressed"))).toEqual([]);
    expect(await Bun.file(join(src, "empresas.sqlite")).text()).toBe("empresa".repeat(1000));
  }));

test("a new file during compression prevents removal of the entire month", () =>
  fixture(async (root, src) => {
    await writeFile(join(root, "zstd"), `#!/bin/bash
touch data/sqlite/2023-09/new
exec "${Bun.which("zstd")}" "$@"
`, { mode: 0o755 });
    const result = compress(root, root + ":" + Bun.env.PATH);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toContain("Source changed");
    expect(await readdir(join(root, "data/sqlite/compressed"))).toEqual([]);
    expect(await Bun.file(join(src, "empresas.sqlite")).exists()).toBe(true);
    expect(await Bun.file(join(src, "new")).exists()).toBe(true);
  }));

test("validates the compression level before processing the month", () =>
  fixture(async (root, src, dest) => {
    for (const level of ["0", "20", "9.5", "fast"]) {
      const result = compress(root, undefined, level);
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr.toString()).toContain("CNPJ_ZSTD_LEVEL");
    }
    const input = join(src, "empresas.sqlite");
    const expected = Bun.spawnSync(["zstd", "-9", "-T0", "-c", input]);
    expect(expected.exitCode).toBe(0);
    const result = compress(root, undefined, "9");
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("Zstd level 9");
    const archive = await Bun.file(join(dest, "empresas.sqlite.zst")).bytes();
    expect(Buffer.from(archive).equals(expected.stdout)).toBe(true);
  }));
