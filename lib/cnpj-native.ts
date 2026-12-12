import { Database } from "bun:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir, endianness } from "node:os";
import { join } from "node:path";

// Compile once per process, in a private directory. Never load binaries
// from a snapshot. Both inputs of a diff must use the same encoding.
async function compileNative() {
  if (Bun.env.CNPJ_NATIVE_HASH === "0" || !Bun.which("cc")) return null;
  const dir = await mkdtemp(join(tmpdir(), "cnpj-xxh3-"));
  const path = join(dir, "cnpjhash.so");
  try {
    const result = Bun.spawnSync(
      [
        "cc",
        "-O3",
        "-shared",
        "-fPIC",
        join(import.meta.dir, "cnpj-hash.c"),
        "-o",
        path,
        "-lxxhash",
      ],
      { stdout: "ignore", stderr: "pipe" },
    );
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    using probe = new Database(":memory:");
    probe.loadExtension(path);
    return await Bun.file(path).bytes();
  } catch (error) {
    console.log("Native XXH3 unavailable, using JSON hashes:", String(error));
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

let native: ReturnType<typeof compileNative> | undefined;
export async function hashBackend() {
  const binary = await (native ??= compileNative());
  return {
    native: !!binary,
    version: binary
      ? "xxh3-64/typed-v1/" + endianness()
      : "xxh3-64/json-array/v1",
    async install(db: Database) {
      if (!binary) {
        db.function("row_xxh3", (values: string) =>
          BigInt.asIntN(64, Bun.hash.xxHash3(values)),
        );
        return (fields: string) => `row_xxh3(json_array(${fields}))`;
      }
      // The loaded module stays mapped until SQLite closes this connection.
      const dir = await mkdtemp(join(tmpdir(), "cnpj-xxh3-"));
      try {
        const path = join(dir, "cnpjhash.so");
        await Bun.write(path, binary);
        db.loadExtension(path);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      return (fields: string) => `cnpj_hash(${fields})`;
    },
  };
}
