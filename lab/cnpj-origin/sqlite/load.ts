import { join } from "node:path";
const [dir, url, format, mode, repeat] = Bun.argv.slice(2);
const keys: string[] = await Bun.file(join(dir, "keys.json")).json();
let seed = 4021 + Number(repeat);
for (let i = keys.length - 1; i > 0; i--) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  const j = Math.floor((seed / 2 ** 32) * (i + 1));
  [keys[i], keys[j]] = [keys[j], keys[i]];
}
const ms: number[] = [];
const decoder = new TextDecoder();
const start = performance.now();
let next = 0;
async function worker() {
  while (performance.now() - start < (mode === "cold" ? 3500 : 4000)) {
    const id = keys[mode === "hot" ? next++ % 100 : next++];
    const t = performance.now();
    const r = await fetch(url + "v1/2026-12/" + id + ".json", {
      headers: { "Accept-Encoding": "gzip" },
    });
    if (
      r.status !== 200 ||
      JSON.parse(decoder.decode(await r.arrayBuffer())).cnpj !== id
    )
      throw Error("bad reply " + r.status);
    ms.push(performance.now() - t);
  }
}
process.on("SIGTERM", () => {
  console.error({ format, mode, repeat, completed: ms.length });
  process.exit(124);
});
await Promise.all(Array.from({ length: 4 }, worker));
const seconds = (performance.now() - start) / 1000;
ms.sort((a, b) => a - b);
const pct = (p: number) => +ms[Math.ceil(ms.length * p) - 1].toFixed(3);
console.log(
  JSON.stringify({
    format,
    mode,
    repeat,
    seconds: +seconds.toFixed(3),
    completed: ms.length,
    rps: +(ms.length / seconds).toFixed(1),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
  }),
);
