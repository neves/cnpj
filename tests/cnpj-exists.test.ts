import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarClienteCnpj } from "../lib/offline/exists";

import { Database } from "bun:sqlite";
import { buildIndex } from "../lib/offline/exists-build";

test("establishments over static HTTP ranges", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cnpj-"));
  try {
    const source = join(dir, "snapshot.sqlite");
    using db = new Database(source);
    db.run("CREATE TABLE estabelecimentos (cnpj_basico, cnpj_ordem)");
    db.run(
      "INSERT INTO estabelecimentos VALUES (99999999,9999),(0,2),(0,1),(99999999,1),(1,3),(0,2),(0,'E08G')",
    );
    expect(buildIndex(source, join(dir, "data"))).toEqual({
      primary: 2,
      branches: 3,
      skipped: 1,
    });
    db.run(
      "ALTER TABLE estabelecimentos ADD COLUMN situacao_cadastral DEFAULT '08'",
    );
    db.run(
      "UPDATE estabelecimentos SET situacao_cadastral = '02' WHERE (cnpj_basico = 0 AND cnpj_ordem = 1) OR cnpj_basico = 1",
    );
    expect(buildIndex(source, join(dir, "active"), true)).toEqual({
      primary: 1,
      branches: 1,
      skipped: 0,
    });
    const ranges: (string | null)[] = [];
    using server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        ranges.push(req.headers.get("Range"));
        return new Response(Bun.file(join(dir, new URL(req.url).pathname)));
      },
    });
    const active = criarClienteCnpj(
      server.url.href + "active/cnpj-ativas.bitmap",
    );
    expect(await active.exists("00000000")).toBe(true);
    expect(await active.exists("99999999")).toBe(false);
    expect(await active.exists("000000000002")).toBe(false);
    expect(await active.exists("000000010003")).toBe(true);
    ranges.length = 0;
    const client = criarClienteCnpj(server.url.href + "data/cnpj.bitmap");
    expect(await client.exists("00.000.000/0001-91")).toBe(true);
    expect(await client.exists("00000000000272")).toBe(true);
    expect(await client.exists("000000010001")).toBe(false);
    expect(await client.exists("000010000001")).toBe(false);
    expect(await client.exists("99999999")).toBe(true);
    expect(await client.exists("50000000")).toBe(false);
    expect(await client.exists("999999999999")).toBe(true);
    expect(await client.exists("000000010003")).toBe(true);
    expect(await client.exists("000000010002")).toBe(false);
    expect(await client.exists("000010000002")).toBe(false);
    expect(await client.exists("00000000000192")).toBe(false);
    expect(await client.exists("00000000000273")).toBe(false);
    expect(await client.exists("000000000000")).toBe(false);
    await expect(client.exists("123")).rejects.toThrow();
    await expect(client.exists("00.000.000/E08G-12")).rejects.toThrow();
    expect(ranges).toEqual([
      "bytes=0-0",
      "bytes=0-7",
      "bytes=400004-400009",
      "bytes=0-0",
      "bytes=125-125",
      "bytes=12499999-12499999",
      "bytes=6250000-6250000",
      "bytes=399996-400003",
      "bytes=400010-400012",
      "bytes=0-7",
      "bytes=400004-400009",
      "bytes=0-7",
      "bytes=400004-400009",
      "bytes=4-11",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ignored ranges fail without an automatic retry", async () => {
  let calls = 0;
  const client = criarClienteCnpj("/data", async () => {
    calls++;
    return new Response("ignored range");
  });
  for (let i = 0; i < 2; i++)
    await expect(client.exists("00000000000191")).rejects.toThrow(Error);
  expect(calls).toBe(2);
});

test("rejects extra response bytes", async () => {
  const client = criarClienteCnpj(
    "/data",
    async () =>
      new Response("ab", {
        status: 206,
        headers: { "Content-Range": "bytes 0-0/12500000" },
      }),
  );
  await expect(client.exists("00000000")).rejects.toThrow(Error);
});

test("reads one byte when CORS hides Content-Range", async () => {
  const client = criarClienteCnpj(
    "/cnpj.bitmap",
    async () => new Response(new Uint8Array([64]), { status: 206 }),
  );
  expect(await client.exists("12345678")).toBe(true);
  expect(await client.exists("12345679")).toBe(false);
});

test("rejects an incorrect visible Content-Range", async () => {
  const client = criarClienteCnpj(
    "/cnpj.bitmap",
    async () =>
      new Response("a", {
        status: 206,
        headers: { "Content-Range": "bytes 1-1/12500000" },
      }),
  );
  await expect(client.exists("00000000")).rejects.toThrow(Error);
});

test("minified browser client stays below 1000 bytes", async () => {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, "../lib/offline/exists.ts")],
    target: "browser",
    minify: true,
  });
  expect(build.success).toBe(true);
  expect(build.outputs[0].size).toBeLessThan(1000);
});

test("invalid branch offsets fail before a second request", async () => {
  let calls = 0;
  const client = criarClienteCnpj("/cnpj.bitmap", async () => {
    calls++;
    return new Response(new Uint32Array([400004, 400003]), { status: 206 });
  });
  await expect(client.exists("000000000002")).rejects.toThrow(Error);
  expect(calls).toBe(1);
});
