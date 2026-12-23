// Node, loopback only. Bodies are the actual files written by the candidate builders.
import { createServer } from "node:http";
import { readFile, open } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert";
import { gunzipSync } from "node:zlib";
import { client } from "./client.mjs";

const root = process.cwd();
const load = (name) => JSON.parse(readFileSync(name + ".json"));
const baseline = "reference-named-gz-1";
const schema = load("schema");
const keys = load("queries");
const expected = keys.map((k) =>
  JSON.parse(
    gunzipSync(readFileSync(baseline + "/" + k.slice(0, 3) + "/" + k)),
  ),
);
let traffic = 0,
  calls = 0;
const server = createServer(async (req, res) => {
  const file = root + req.url;
  calls++;
  if (!/^\/[a-z0-9-]+\/[a-z0-9/]+$/i.test(req.url))
    return res.writeHead(400).end();
  try {
    const range = req.headers.range;
    if (range) {
      const [start, end] = range.slice(6).split("-").map(Number);
      const n = end - start + 1;
      const fh = await open(file);
      try {
        const size = (await fh.stat()).size;
        if (end >= size) return res.writeHead(416).end();
        const data = Buffer.alloc(n);
        if ((await fh.read(data, 0, n, start)).bytesRead !== n)
          throw Error("short read");
        traffic += n;
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${size}`,
          "Content-Length": n,
        });
        res.end(data);
      } finally {
        await fh.close();
      }
    } else {
      const body = await readFile(file);
      traffic += body.length;
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Length": body.length,
        "Content-Encoding": req.url.includes("-br-") ? "br" : "gzip",
      });
      res.end(body);
    }
  } catch (e) {
    res.writeHead(500).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = "http://127.0.0.1:" + server.address().port + "/";
const results = {};
const expand = ([cnpj, e, c, s, q, descricoes]) => {
  const obj = (table, row) =>
    row && Object.fromEntries(schema[table].map((k, i) => [k, row[i]]));
  return {
    cnpj,
    estabelecimento: obj("estabelecimentos", e),
    empresa: obj("empresas", c),
    simples: obj("simples", s),
    socios: q.map((r) => obj("socios", r)),
    descricoes,
  };
};
const percentile = (arr, p) =>
  arr.slice().sort((a, b) => a - b)[Math.ceil(arr.length * p) - 1];
const summary = (arr) =>
  Object.fromEntries(
    [0.5, 0.95, 0.99].map((p) => [p, Number(percentile(arr, p).toFixed(3))]),
  );
for (const name of [
  baseline,
  "bucket-named-gz-128",
  "bucket-tuple-gz-128",
  "bucket-tuple-br-128",
  "pack-tuple-gz-1",
  "pack-tuple-gz-8",
  "fixed-tuple-gz-8-4096",
  "hybrid-1024",
]) {
  const url = origin + name;
  async function read(id, i, n) {
    const res = await fetch(url + "/" + id, {
      headers: { Range: `bytes=${i}-${i + n - 1}` },
    });
    if (res.status !== 206) throw Error(res.status);
    return Buffer.from(await res.arrayBuffer());
  }
  const lookup = name.startsWith("hybrid")
    ? client(url, schema, { bins: load(name).mod })
    : async (k) => {
        const root = +k.slice(0, 8);
        if (name === baseline)
          return (await fetch(url + "/" + k.slice(0, 3) + "/" + k)).json();
        if (name.startsWith("bucket")) {
          const rows = await (
            await fetch(url + "/" + Math.floor(root / 128))
          ).json();
          return name.includes("named")
            ? rows.find((x) => x.cnpj === k)
            : expand(rows.find((x) => x[0] === k));
        }
        const id = root >> 11;
        let rows;
        if (name.startsWith("pack")) {
          const width = +name.split("-").at(-1);
          const offsets = await read(
            id,
            Math.floor((root % 2048) / width) * 4,
            8,
          );
          const start = offsets.readUInt32LE();
          rows = JSON.parse(
            gunzipSync(await read(id, start, offsets.readUInt32LE(4) - start)),
          );
        } else {
          const buf = await read(id, ((root % 2048) >> 3) * 4096, 4096);
          const n = buf.readUInt32LE();
          rows =
            n === 0xffffffff
              ? await (await fetch(url + "/x" + (root >> 3))).json()
              : JSON.parse(gunzipSync(buf.subarray(4, 4 + n)));
        }
        return expand(rows.find((x) => x[0] === k));
      };
  const t0 = performance.now();
  let i = 0;
  const timeout = setTimeout(
    () => {
      writeFileSync(
        "cutoff-" + name + ".json",
        JSON.stringify({ i, seconds: (performance.now() - t0) / 1000 }),
      );
      process.exit(124);
    },
    load(baseline).seconds * 1000,
  );
  const times = [],
    bytes = [],
    cost = [];
  for (i = 0; i < keys.length; i++) {
    traffic = calls = 0;
    const t = performance.now();
    const row = await lookup(keys[i]);
    const ms = performance.now() - t;
    deepStrictEqual(row, expected[i]);
    if (i >= 32) {
      times.push(ms);
      bytes.push(traffic);
      cost.push(calls);
    }
  }
  clearTimeout(timeout);
  const predicted = (rtt, mbps) =>
    summary(times.map((t, i) => t + cost[i] * rtt + (bytes[i] * 0.008) / mbps));
  results[name] = {
    n: times.length,
    calls: cost.reduce((a, b) => a + b),
    ms: summary(times),
    bytes: summary(bytes),
    fast: predicted(20, 50),
    mobile: predicted(80, 5),
    weak: predicted(100, 1),
  };
  console.log(name, results[name]);
  writeFileSync("http.json", JSON.stringify(results));
}
server.close();
