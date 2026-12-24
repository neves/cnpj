// Run from the repository root with Bun. All candidate indexes stay in memory.
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const dir = Bun.argv[2] ?? "data/exports/cnpj-2026-12";
const bitmap = 12_500_000, directory = 400_004, buckets = 32749;
const original = await Bun.file("lib/offline/exists.ts").text();
// Reuse the production validation and Range handling in each browser bundle.
const single = original.slice(0, original.indexOf("  const branches")) +
  original.slice(original.indexOf("  async function read")).replaceAll("read(branches,", "read(url,");
function lookup(source: string, code: string) {
  const start = source.indexOf("      const [start, end]");
  assert(start > 0);
  return source.slice(0, start) + code + "\n    },\n  };\n}\n";
}
const packed = single.replace("((root / 1000) | 0) * 4", "12500000 + ((root / 1000) | 0) * 4")
  .replace("start < 400004", "start < 12900004");
const words = lookup(packed, `
      const [start, end] = new Uint32Array(
        (await read(url, 12500000 + ((root / 1000) | 0) * 4, 8)).buffer);
      if (start < 12900004 || end < start || (end - start) % 4) throw Error();
      return end > start && new Uint32Array((await read(url, start, end - start)).buffer)
        .includes(+digits.slice(5, 12));`);
const fixed = lookup(single, `
      const key = +digits.slice(0, 12);
      const size = url.endsWith("-ativas.idx") ? 320 : 640;
      return new Uint32Array((await read(url, 12500000 + key % 32749 * size, size)).buffer)
        .includes(Math.floor(key / 32749));`);
for (const [name, source] of Object.entries({ original, packed, words, fixed })) {
  const bundle = await Bun.build({
    entrypoints: ["client.ts"], target: "browser", minify: true,
    plugins: [{ name: "source", setup(build) {
      build.onResolve({ filter: /^client\.ts$/ }, () => ({ path: "client.ts", namespace: "memory" }));
      build.onLoad({ filter: /.*/, namespace: "memory" }, () => ({ contents: source, loader: "ts" }));
    }}],
  });
  const bytes = Buffer.from(await bundle.outputs[0].arrayBuffer());
  console.log(name, bytes.length, gzipSync(bytes, { level: 9 }).length);
  if (name === "original") continue;
  const { criarClienteCnpj } = await import("data:text/javascript;base64," + bytes.toString("base64"));
  for (const suffix of ["", "-ativas"]) {
    const bits = await Bun.file(join(dir, "cnpj" + suffix + ".bitmap")).bytes();
    const src = Buffer.from(await Bun.file(join(dir, "filiais" + suffix + ".bin")).arrayBuffer());
    assert.equal(bits.length, bitmap);
    const count = (src.length - directory) / 3;
    const slots = suffix ? 80 : 160;
    const index = Buffer.alloc(bitmap + (name === "fixed" ? buckets * slots * 4 :
      directory + count * (name === "words" ? 4 : 3)));
    index.set(bits);
    const used = new Uint32Array(buckets);
    let pos = bitmap + directory, total = 0, max = 0, seen = 0;
    if (name === "fixed") index.fill(255, bitmap);
    for (let prefix = 0; prefix < 100000; prefix++) {
      const a = src.readUInt32LE(prefix * 4), b = src.readUInt32LE(prefix * 4 + 4);
      if (name !== "fixed") index.writeUInt32LE(pos, bitmap + prefix * 4);
      for (let i = a; i < b; i += 3) {
        const low = src.readUIntLE(i, 3), key = prefix * 1e7 + low;
        if (name === "fixed") {
          const bucket = key % buckets, slot = used[bucket]++;
          assert(slot < slots, "bucket overflow");
          pos = bitmap + (bucket * slots + slot) * 4;
          index.writeUInt32LE(Math.floor(key / buckets), pos);
          assert.equal(index.readUInt32LE(pos) * buckets + bucket, key);
        } else {
          const width = name === "words" ? 4 : 3;
          index.writeUIntLE(low, pos, width);
          assert.equal(index.readUIntLE(pos, width), low);
          pos += width;
        }
        seen++;
      }
      const size = name === "fixed" ? slots * 4 : 8 + (b - a) / 3 * (name === "words" ? 4 : 3);
      total += size * ((b - a) / 3);
      max = Math.max(max, size);
    }
    assert.equal(seen, count);
    if (name !== "fixed") {
      assert.equal(pos, index.length);
      index.writeUInt32LE(pos, bitmap + 400000);
    }
    const client = criarClienteCnpj("cnpj" + suffix + ".idx", async (_: string, init: RequestInit) => {
      const range = (init.headers as Record<string,string>).Range.slice(6);
      const [a,b] = range.split("-").map(Number);
      return new Response(index.subarray(a,b+1), {status:206,headers:{"Content-Range":"bytes "+range+"/"+index.length}});
    });
    for (let p = 0; p < 100000; p += 97) {
      const a = src.readUInt32LE(p*4), b = src.readUInt32LE(p*4+4);
      const root = p * 1000;
      assert.equal(await client.exists(String(root).padStart(8,"0")), !!(bits[root>>3] & (1<<(root&7))));
      const lows = new Set<number>();
      for (let i=a; i<b; i+=3) lows.add(src.readUIntLE(i,3));
      for (const low of [2,9999999,...(b>a ? [src.readUIntLE(a,3),src.readUIntLE(b-3,3)] : [])])
        assert.equal(await client.exists(String(p*1e7+low).padStart(12,"0")), lows.has(low));
    }
    console.log(suffix || "all", count, index.length, total/count, max, Math.max(...used));
  }
}
