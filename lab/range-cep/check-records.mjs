import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { bits, tables } from "./reader.mjs";
import { scan } from "./decoder.mjs";
import month from "../../tmp/range-cep/2026-12.mjs";
const file = (name) => readFileSync("tmp/range-cep/" + name);
const old = file("status-details.bin"),
  data = file("cnpj.bin");
const decode = tables(file("joint-3.dict"), file("reasons.dict"));
const lookup = scan(month);
const index = new Uint32Array(1e8),
  fields = new Uint32Array(28951681 * 4),
  phones = new Float64Array(28951681 * 2);
const branches = new Map();
let total = 0,
  active = 0,
  seen = 0;
function save(r, id, row) {
  assert(row);
  let key;
  if (row[0] === 1) {
    key = ++active;
    for (let j = 0; j < 4; j++) fields[4 * (key - 1) + j] = row[j + 1];
    phones[2 * (key - 1)] = row[5];
    phones[2 * (key - 1) + 1] = row[6];
  } else key = 1e8 + row[0] * 65536 + row[1];
  if (id < 0) {
    assert(!index[r]);
    index[r] = key;
  } else {
    const k = r * 2e6 + id;
    assert(!branches.has(k));
    branches.set(k, key);
  }
  total++;
}
for (const branch of [false, true]) {
  const count = branch ? 60750 : 772000;
  for (let i = 0; i < count; i++) {
    const start = (i + (branch ? 772001 : 0)) * 512;
    lookup(
      Uint8Array.from(data.subarray(start, start + 1024)),
      i,
      branch,
      save,
    );
  }
  console.log({ total, active });
}
assert.equal(total, 74791845);
assert.equal(active, 28951681);
for (const branch of [false, true]) {
  const n = branch ? 42500 : 444000,
    L = branch ? 1016 : 966;
  for (let i = 0; i < n; i++) {
    const start = (branch ? 428904000 : 0) + i * L;
    const g = bits(old.subarray(start, start + L));
    for (
      let j = 0, end = branch ? g(8) : Math.ceil((1e8 - i) / n);
      j < end;
      j++
    ) {
      let r = i + j * n,
        key, excluded = false;
      if (branch) {
        const q = g(12),
          v = g(5) + 2,
          o = v === 33 ? g(21) : Math.floor(v / 10) * 36 + (v % 10);
        r = q * n + ((i + n - ((7919 * (o - 1)) % n)) % n);
        const order = o.toString(36),
          k = r * 2e6 + (+order || 10000 + o) - 2;
        excluded = /[a-z]/.test(order);
        if (!excluded) {
          key = branches.get(k);
          assert(branches.delete(k));
        }
      } else key = index[r];
      const row = decode(g, r, branch);
      if (excluded) continue;
      if (!row) {
        assert(!key);
        continue;
      }
      if (row[0] === 1) {
        assert(key > 0 && key < 1e8);
        for (let k = 0; k < 4; k++)
          assert.equal(fields[4 * (key - 1) + k], row[k + 1]);
        assert.equal(phones[2 * (key - 1)], row[5]);
        assert.equal(phones[2 * (key - 1) + 1], row[6]);
      } else assert.equal(key, 1e8 + row[0] * 65536 + row[1]);
      seen++;
    }
  }
  console.log({ seen });
}
assert.equal(seen, total);
assert.equal(branches.size, 0);
