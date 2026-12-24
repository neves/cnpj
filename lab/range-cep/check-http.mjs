import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { digits } from "../autocomplete-assets/format.mjs";
import { bits, tables } from "./reader.mjs";
import {
  criarClienteCnpj,
  validate as bundledValidate,
} from "../../tmp/range-cep/client.mjs";

import month from "../../tmp/range-cep/2026-12.mjs";
import {
  criarClienteCnpj as core,
  validate as coreValidate,
} from "../../tmp/range-cep/core.mjs";
import { validate } from "../../tmp/range-cep/validate.mjs";
import { gzipSync } from "node:zlib";
const dir = "tmp/range-cep/";
const file = (name) => readFileSync(dir + name);
const src = file("status-details.bin"),
  decode = tables(file("joint-3.dict"), file("reasons.dict"));
const cases = new Map();
const add = (r, o, row) =>
  cases.set(
    digits(
      String(r).padStart(8, "0") +
        o.toString(36).toUpperCase().padStart(4, "0"),
    ),
    row,
  );
for (const r of [
  0,
  1,
  771999,
  99999999,
  ...Array.from({ length: 250 }, (_, i) => i * 397543),
]) {
  const start = (r % 444000) * 966,
    g = bits(src.subarray(start, start + 966));
  for (let x = r % 444000; x <= r; x += 444000) {
    const row = decode(g, x, false);
    if (x === r) add(r, 1, row);
  }
}
let alpha = 0,
  rare = false;
for (let i = 0; i < 42500; i++) {
  const start = 428904000 + i * 1016,
    g = bits(src.subarray(start, start + 1016));
  for (let j = 0, n = g(8); j < n; j++) {
    const q = g(12),
      v = g(5) + 2,
      o = v === 33 ? g(21) : Math.floor(v / 10) * 36 + (v % 10);
    const r = q * 42500 + ((i + 42500 - ((7919 * (o - 1)) % 42500)) % 42500);
    const row = decode(g, r, true);
    const a = /[a-z]/.test(o.toString(36));
    if (a) alpha++;
    if (!rare && Math.floor(row[0] / 100) === 1) {
      add(r, o, row);
      rare = true;
    }
    if (a || (j === 0 && i % 97 === 0) || o === parseInt("9999", 36))
      add(r, o, row);
  }
}
assert.equal(alpha, 1);
function originalBranch(r, o) {
  const i = (r + 7919 * (o - 1)) % 42500,
    start = 428904000 + i * 1016,
    g = bits(src.subarray(start, start + 1016));
  for (let n = g(8); n--;) {
    const q = g(12),
      v = g(5) + 2,
      ord = v === 33 ? g(21) : Math.floor(v / 10) * 36 + (v % 10);
    const root =
      q * 42500 + ((i + 42500 - ((7919 * (ord - 1)) % 42500)) % 42500);
    const row = decode(g, root, true);
    if (r === root && o === ord) return row;
  }
  return null;
}
for (const r of [60749 - 7919, 60750 - 7919, 99999999])
  add(r, 2, originalBranch(r, 2));
let calls = 0,
  mode = "";
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    calls++;
    const range = req.headers.get("Range");
    assert.match(range, /^bytes=\d+-\d+$/);
    const [a, b] = range.slice(6).split("-").map(Number);
    assert.equal(b - a + 1, 1024);
    if (mode === "ignored") return new Response("ignored");
    if (mode === "redirect") return Response.redirect(server.url.href);
    if (mode === "hidden")
      return new Response(await fileSlice(a, b), { status: 206 });
    if (mode === "wrong" || mode === "short")
      return new Response(new Uint8Array(mode === "wrong" ? 1024 : 1023), {
        status: 206,
        headers: {
          "Content-Range":
            mode === "wrong"
              ? "bytes 1-2/3"
              : "bytes " + range.slice(6) + "/426369024",
        },
      });
    return new Response(Bun.file(dir + "pages.bin"));
  },
});
function fileSlice(a, b) {
  return Bun.file(dir + "pages.bin")
    .slice(a, b + 1)
    .arrayBuffer();
}
try {
  assert.deepEqual(month.dict, Uint8Array.from(file("pages.dict")));
  assert.equal(
    month.url,
    new URL("../../tmp/range-cep/pages.bin", import.meta.url).href,
  );
  assert.throws(
    () => core({ ...month, layout: [2, ...month.layout.slice(1)] }),
    RangeError,
  );
  assert(gzipSync(file("client.mjs"), { level: 9 }).length <= 3072);
  const local = Bun.file(dir + "pages.bin");
  const fromFile = criarClienteCnpj(local);
  const fromMonth = core(month, local);
  await assert.rejects(
    criarClienteCnpj(new Blob())(cases.keys().next().value),
    RangeError,
  );
  for (const check of [validate, bundledValidate, coreValidate]) {
    assert.equal(check("00000000000192"), false);
    assert.equal(check(digits("000000000000")), false);
    assert.throws(() => check("123"), TypeError);
  }
  for (const [id, expected] of cases) {
    assert(validate(id) && bundledValidate(id) && coreValidate(id));
    assert.deepEqual(await fromFile(id), expected);
    assert.deepEqual(await fromMonth(id), expected);
  }
  assert.equal(calls, 0);
  console.log(cases.size, "local lookups verified per client");
  for (const lookup of [
    criarClienteCnpj(server.url.href),
    core({ ...month, url: server.url.href }),
  ]) {
    calls = 0;
    mode = "";
    assert.equal(await lookup("00000000000192"), null);
    assert.equal(await lookup(digits("000000000000")), null);
    await assert.rejects(lookup("123"), TypeError);
    assert.equal(calls, 0);
    for (const [id, row] of cases) {
      const prev = calls;
      assert.deepEqual(await lookup(id), row, id);
      assert.equal(calls, prev + 1);
    }
    const id = cases.keys().next().value;
    for (mode of ["ignored", "redirect", "wrong", "short"])
      await assert.rejects(lookup(id));
    mode = "hidden";
    assert.deepEqual(await lookup(id), cases.get(id));
    assert(rare);
    console.log(
      cases.size,
      "HTTP lookups verified",
      new Set(
        [...cases.values()].map((row) =>
          row ? (row[0] === 1 ? 2 : Math.floor(row[0] / 100)) : 0,
        ),
      ),
    );
  }
  if(Bun.argv.includes("--unified")){mode=""; await (await import("./check-unified.mjs")).compare(cases,server.url.href);}
} finally {
  server.stop(true);
}
