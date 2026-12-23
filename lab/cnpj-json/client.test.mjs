import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { client } from "./client.mjs";

const schema = {
  estabelecimentos: ["status"],
  empresas: ["name"],
  simples: ["mei"],
  socios: ["partner"],
};
const make = (key) => [key, ["02"], ["Example"], null, [["A"], ["B"]], {}];
const primary = "00000000000191";
const secondary = "00000000000272";
const base = "https://example.invalid/v1";

function fixture(body) {
  const requests = [];
  const lookup = client(base, schema, {
    get: async (url, options) => {
      assert.equal(url, base + "/p0");
      requests.push(options.headers.Range);
      const [start, end] = options.headers.Range.slice(6)
        .split("-")
        .map(Number);
      return new Response(body.slice(start, end + 1), {
        status: 206,
        headers: { "Content-Range": `bytes ${start}-${end}/${body.length}` },
      });
    },
  });
  return { requests, lookup };
}
test("empty slot, invalid format, wrong DV and wrong record", async () => {
  const blank = fixture(Buffer.alloc(1024));
  await assert.rejects(blank.lookup("1234"), TypeError);
  assert.equal(await blank.lookup(primary), null);
  assert.deepEqual(blank.requests, ["bytes=0-1023"]);
  const buf = Buffer.alloc(1024);
  const compressed = gzipSync(JSON.stringify(make(primary)));
  buf.writeUInt32LE(compressed.length);
  compressed.copy(buf, 4);
  const { lookup } = fixture(buf);
  assert.equal(await lookup("00000000000199"), null);
  assert.equal((await lookup("00.000.000/0001-91")).empresa.name, "Example");
  const wrong = gzipSync(JSON.stringify(make(secondary)));
  buf.writeUInt32LE(wrong.length);
  wrong.copy(buf, 4);
  await assert.rejects(lookup(primary), /Wrong slot/);
});
test("overflow uses one additional range in the same file and restores every partner", async () => {
  const row = make(primary);
  row[4] = Array.from({ length: 2585 }, (_, i) => [String(i)]);
  const extra = gzipSync(JSON.stringify(row));
  const buf = Buffer.alloc(256 * 1024);
  buf.writeUInt32LE(2 ** 31 + buf.length);
  buf.writeUInt32LE(extra.length, 4);
  const { requests, lookup } = fixture(Buffer.concat([buf, extra]));
  const result = await lookup(primary);
  assert.equal(result.socios.length, 2585);
  assert.equal(result.socios[2584].partner, "2584");
  assert.deepEqual(requests, [
    "bytes=0-1023",
    `bytes=262144-${buf.length + extra.length - 1}`,
  ]);
});
test("a hash collision cannot produce a hit and missing files are errors", async () => {
  let n = 0;
  const expected =
    createHash("sha256")
      .update(secondary.slice(0, 12))
      .digest()
      .readUInt32BE() % 262144;
  const lookup = client(base, schema, {
    get: async (url) => {
      assert.equal(url, base + "/b" + expected);
      return Response.json(
        n++ ? [make(primary), make(secondary)] : [make(primary)],
      );
    },
  });
  assert.equal(await lookup(secondary), null);
  assert.equal((await lookup(secondary)).cnpj, secondary);
  for (const status of [200, 404, 416, 503]) {
    const bad = client(base, schema, {
      get: async () => new Response("wrong", { status }),
    });
    await assert.rejects(bad(primary), /206/);
  }
});
