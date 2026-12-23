import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const csv = (path) =>
  readFileSync(path, "utf8").trim().split("\n").slice(1).map((r) =>
    r.split(",").map(Number)
  );
const expected = new Map(csv("files.csv").filter((r) => r[3]));
console.log(
  "variant,assets,records,mean_bytes,p95_bytes,max_bytes,estimated_MiB",
);
for (
  const entry of readdirSync(".", { withFileTypes: true }).filter((d) =>
    d.isDirectory()
  ).map((x) => x.name).sort()
) {
  const rows = csv(entry + "/sizes.csv"),
    sizes = rows.map((r) => r[2]).sort((a, b) => a - b);
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length);
  for (const [id, n, size] of rows) {
    assert.equal(expected.get(id), n);
    assert(size > 0);
  }
  const n = rows.length, total = rows.reduce((sum, r) => sum + r[1], 0);
  const mean = sizes.reduce((a, b) => a + b, 0) / n;
  console.log(
    [
      entry,
      n,
      total,
      mean.toFixed(3),
      sizes[Math.ceil(n * .95) - 1],
      sizes.at(-1),
      n === expected.size ? (mean * 20000 / 2 ** 20).toFixed(2) : "",
    ].join(","),
  );
}
