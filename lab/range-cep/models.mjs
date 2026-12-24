import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { bits, tables } from "./reader.mjs";
import assert from "node:assert/strict";
export function compare({
  joint,
  reasons,
  size,
  codes,
  freq,
  unchanged,
  compact,
  branchKeys,
  branchLengths,
  branchCodes,
  choose,
}) {
  const js = execFileSync("bun", [
    "build",
    "lab/range-cep/reader.mjs",
    "--minify",
  ]);
  function report(dict) {
    const raw = Buffer.concat([js, dict, reasons]);
    const encoded = Buffer.concat([dict, reasons]).toString("base64");
    const inline =
      js +
      `const b=Uint8Array.from(atob("${encoded}"),c=>c.charCodeAt(0));export const dictionaries=[b.subarray(0,${dict.length}),b.subarray(${dict.length})];`;
    return {
      raw: raw.length,
      gzip: gzipSync(raw, { level: 9 }).length,
      inline: inline.length,
      inlineGzip: gzipSync(inline, { level: 9 }).length,
    };
  }
  console.log("baseline", report(joint));
  // 8014 center bits, 2331 area bits, 1062 flags bits.
  const start = 8014 + 2331 + 1062;
  const read = bits(joint.subarray(start >> 3));
  read(start & 7);
  const n = read(12),
    escape = read(4) + 1,
    old = new Map(),
    widths = [4, 10, 16, 24];
  assert.equal(n, 644);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last += read(widths[read(2)]);
    old.set(last, read(4) + 1);
  }
  const keys = [...freq.keys()].sort(
    (a, b) => freq.get(b) - freq.get(a) || a - b,
  );
  for (const limit of [644, 384, 256, 192, 128, 96, 64]) {
    if (process.argv[2] === "--compact" && limit !== 64) continue;
    const keep = keys.slice(0, limit).sort((a, b) => a - b);
    const heap = keep.map((k) => [freq.get(k), [k]]);
    heap.push([keys.slice(limit).reduce((s, k) => s + freq.get(k), 0), [-1]]);
    const lengths = new Map();
    while (heap.length > 1) {
      heap.sort((a, b) => a[0] - b[0]);
      const [a, b] = heap.splice(0, 2),
        all = a[1].concat(b[1]);
      for (const k of all) lengths.set(k, (lengths.get(k) || 0) + 1);
      heap.push([a[0] + b[0], all]);
    }
    if (limit === 644) {
      lengths.clear();
      for (const [k, v] of old) lengths.set(k, v);
      lengths.set(-1, escape);
    }
    assert(Math.max(...lengths.values()) <= 16);
    const change = new Int8Array(1 << 24);
    for (const k of keys)
      change[k] =
        (lengths.get(k) ?? lengths.get(-1) + 24) - (old.get(k) ?? escape + 24);
    const roots = limit === 644 ? size.slice() : compact.slice();
    for (let i = 0; i < roots.length; i++)
      if (codes[i]) roots[i] += change[codes[i] - 1];
    if (process.argv[2] === "--partition") {
      if (![64, 256].includes(limit)) continue;
      const save = (name, array) =>
        writeFileSync("tmp/range-cep/partition-" + name, array);
      save("roots" + limit, roots);

      save("keys", branchKeys);
      save(
        "lengths" + limit,
        branchLengths.map(
          (v, i) => v + (branchCodes[i] ? change[branchCodes[i] - 1] : 0),
        ),
      );
      continue;
    }
    function simulate() {
      let branch = { bytes: Infinity };
      for (const n of [
        42500, 44000, 45000, 46000, 47000, 48000, 48500, 49000, 50000, 52000,
        55000,
      ]) {
        const groups = new Uint16Array(n).fill(8);
        const saved = n >= 48829 ? 1 : 0;
        for (let i = 0; i < branchKeys.length; i++) {
          groups[branchKeys[i] % n] +=
            branchLengths[i] -
            saved +
            (branchCodes[i] ? change[branchCodes[i] - 1] : 0);
        }
        const width = Math.ceil(Math.max(...groups) / 8);
        if (width <= 1024 && n * width < branch.bytes)
          branch = { n, width, bytes: n * width };
      }
      const best = choose(roots);
      let originalDates;
      if (limit !== 644) {
        for (let i = 0; i < roots.length; i++)
          roots[i] += unchanged[i] - compact[i];
        originalDates = choose(roots);
        console.log(
          "original dates",
          limit,
          originalDates,
          originalDates.bytes + branch.bytes,
        );
      }
      return { best, branch, originalDates };
    }
    const out = Buffer.alloc(joint.length);
    let pos = 0;
    function put(v, n) {
      while (n--) {
        out[pos >> 3] |= ((v >> n) & 1) << (pos & 7);
        pos++;
      }
    }
    function copy(a, b) {
      for (let i = a; i < b; i++) put(joint[i >> 3] >> (i & 7), 1);
    }
    if (limit !== 644) {
      put(50, 10);
      put(8, 4);
      for (let j = 5; j < 500; j += 10) copy(14 + j * 16, 30 + j * 16);
    }
    copy(8014, start);
    put(limit, 12);
    put(lengths.get(-1) - 1, 4);
    let prior = 0;
    for (const k of [...lengths.keys()]
      .filter((k) => k >= 0)
      .sort((a, b) => a - b)) {
      const delta = k - prior,
        w = widths.findIndex((n) => delta < 2 ** n);
      put(w, 2);
      put(delta, widths[w]);
      put(lengths.get(k) - 1, 4);
      prior = k;
    }
    copy(start + 11222, start + 11222 + 3 + 1006 + 3 + 926);
    const dict = out.subarray(0, Math.ceil(pos / 8));
    tables(dict, reasons, limit === 644);
    if (process.argv[2] === "--compact") {
      writeFileSync("tmp/range-cep/compact.dict", dict);
      return;
    }
    const { best, branch, originalDates } = simulate();
    if (originalDates) {
      const full = Buffer.concat([joint.subarray(0, 900), dict]);
      // The first 814 compact bits were replaced by the original 8014 bits.
      joint.copy(full, 0, 0, 1002);
      tables(full, reasons);
      console.log(
        "500 centers",
        limit,
        full.length + reasons.length,
        report(full),
      );
    }
    console.log({
      ...report(dict),
      limit,
      best,
      branch,
      total: best.bytes + branch.bytes,
      dict: dict.length + reasons.length,
    });
  }
}
