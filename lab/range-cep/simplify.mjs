import { bits, tables } from "./reader.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const file = (name) => readFileSync("tmp/range-cep/" + name);
const data = file("status-details.bin"),
  joint = file("joint-3.dict"),
  reasons = file("reasons.dict");
const decode = tables(joint, reasons);
const centerBits = bits(joint);
centerBits(14);
const centers = Array.from({ length: 500 }, () => centerBits(16));
const unchanged = new Uint8Array(1e8);
const compact = new Uint8Array(1e8);
const size = new Uint8Array(1e8),
  codes = new Uint32Array(1e8);
const freq = new Map(),
  branchKeys = new Float64Array(3315372),
  branchLengths = new Uint8Array(3315372),
  branchCodes = new Uint32Array(3315372);
let bi = 0,
  active = 0,
  present = 0,
  alpha = 0;
for (const branch of [false, true]) {
  const n = branch ? 42500 : 444000,
    len = branch ? 1016 : 966;
  for (let i = 0; i < n; i++) {
    const start = (branch ? 428904000 : 0) + i * len;
    const read = bits(data.subarray(start, start + len));
    let pos = 0;
    const get = (k) => {
      pos += k;
      return read(k);
    };
    const count = branch ? get(8) : Math.ceil((1e8 - i) / n);
    for (let j = 0; j < count; j++) {
      let root = i + j * n,
        order = 1;
      const before = pos;
      if (branch) {
        const q = get(12),
          v = get(5) + 2;
        order = v === 33 ? get(21) : Math.floor(v / 10) * 36 + (v % 10);
        root = q * n + ((i + n - ((7919 * (order - 1)) % n)) % n);
      }
      const row = decode(get, root, branch);
      if (/[a-z]/.test(order.toString(36))) { alpha++; continue; }
      let length = pos - before,
        c = 0;
      if (!branch) unchanged[root] = length;
      if (row) present++;
      if (row?.[0] === 1) {
        active++;
        c = row[3];
        freq.set(c, (freq.get(c) || 0) + 1);
        if (!branch) {
          const date = row[1];
          const delta = date - centers[Math.floor(root / 200000)];
          const wide = date - centers[10 * Math.floor(root / 2000000) + 5];
          compact[root] =
            length +
            3 +
            (Math.abs(wide) >= 128 ? 16 : 0) -
            (Math.abs(delta) >= 16 ? 16 : 0);
          length +=
            10 +
            (date !== 65535 && (date < 19655 || date >= 52421) ? 16 : 0) -
            (Math.abs(delta) >= 16 ? 16 : 0);
        }
      }
      if (branch) {
        const hash = root + 7919 * (order - 1);
        assert(length < 256);
        branchKeys[bi] = hash;
        branchLengths[bi] = length;
        branchCodes[bi++] = row?.[0] === 1 ? c + 1 : 0;
      } else {
        if (row?.[0] !== 1) compact[root] = length;
        size[root] = length;
        codes[root] = row?.[0] === 1 ? c + 1 : 0;
      }
    }
    while (pos < len * 8) assert.equal(get(Math.min(24, len * 8 - pos)), 0);
  }
  console.log({ branch, active, present, alpha });
}
assert.deepEqual([active, present], [28951681, 74791845]);

// Compare fixed block sizes, including the largest block's padding everywhere.
function choose(lengths) {
  let best = { bytes: Infinity };
  for (const n of [
    444000, 450000, 460000, 470000, 478000, 480000, 490000, 500000, 510000,
  ]) {
    const sums = new Uint16Array(n);
    for (let j = 0; j < lengths.length; j += n) {
      const end = Math.min(n, lengths.length - j);
      for (let i = 0; i < end; i++) sums[i] += lengths[i + j];
    }
    let high = 0;
    for (const s of sums) high = Math.max(high, s);
    const width = Math.ceil(high / 8);
    if (width <= 1024 && n * width < best.bytes)
      best = { n, width, bytes: n * width };
  }
  return best;
}
assert.equal(bi, branchKeys.length);
await import("./models.mjs").then((m) =>
  m.compare({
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
  }),
);
