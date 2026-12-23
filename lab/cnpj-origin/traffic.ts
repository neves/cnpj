import { readFileSync } from "node:fs";
import { join } from "node:path";
const [url, dir, kind, parallel] = Bun.argv.slice(2);
const bits = readFileSync(join(dir, "cnpj.bitmap"));
const branches = readFileSync(join(dir, "filiais.bin"));
let seed = 202612;
function next() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
function key(root: number, order: number) {
  let id = String(root).padStart(8, "0") + String(order).padStart(4, "0");
  for (let i = 12; i < 14; i++) {
    let sum = 0;
    for (let j = 0; j < i; j++) sum += +id[j] * (2 + ((i - j - 1) % 8));
    id += ((sum * 10) % 11) % 10;
  }
  return id;
}
function randomKey() {
  if (next() < 3315372 / 74791845) {
    const pos =
      400004 + Math.floor(next() * ((branches.length - 400004) / 3)) * 3;
    let lo = 0,
      hi = 100000;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (branches.readUInt32LE(mid * 4) <= pos) lo = mid;
      else hi = mid;
    }
    const suffix = branches.readUIntLE(pos, 3);
    return key(lo * 1000 + Math.floor(suffix / 10000), suffix % 10000);
  }
  while (true) {
    const root = Math.floor(next() * 1e8);
    if (bits[root >> 3] & (1 << (root & 7))) return key(root, 1);
  }
}
const order = Array.from({ length: 50000 }, randomKey);
const times: number[] = [];
let index = 0,
  bytes = 0,
  rejected = 0;
const start = performance.now();
async function worker() {
  while (
    performance.now() - start < Number(process.env.WINDOW_MS ?? 8000) &&
    index < order.length
  ) {
    const i = index++;
    const id = order[kind === "hot" ? i % 100 : i];
    const t = performance.now();
    const response = await fetch(url + "v1/2026-12/" + id + ".json");
    const buf = await response.arrayBuffer();
    if (response.status === 429) {
      rejected++;
      continue;
    }
    if (
      response.status !== 200 ||
      JSON.parse(new TextDecoder().decode(buf)).cnpj !== id
    )
      throw Error("Unexpected response: " + response.status);
    times.push(performance.now() - t);
    bytes += buf.byteLength;
  }
}
await Promise.all(Array.from({ length: +parallel }, worker));
const seconds = (performance.now() - start) / 1000;
times.sort((a, b) => a - b);
const pct = (p: number) =>
  Number(times[Math.ceil(times.length * p) - 1]?.toFixed(2));
console.log(
  JSON.stringify({
    kind,
    parallel: +parallel,
    seconds: +seconds.toFixed(3),
    ok: times.length,
    rejected,
    rps: +(times.length / seconds).toFixed(1),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    bytes,
  }),
);
