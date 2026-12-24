import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { payload } from "./pages.mjs";

assert.throws(() => payload(new Uint8Array(1023)));
assert.throws(() => payload(new Uint8Array(1024).fill(255)));
for (const part of ["roots", "branches"]) {
  const raw = readFileSync("tmp/range-cep/pages-" + part);
  const sizes = new Uint32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const object = Buffer.alloc((sizes.length + 1) * 512);
  // Distinct synthetic bytes at the exact group lengths from the simulation.
  const sample = Buffer.alloc(1020);
  function fill(i) {
    for (let j = 0; j < sizes[i]; j++)
      sample[j] = (i * 13 + j * 73 + (i >> 8)) & 255;
    return sample.subarray(0, sizes[i]);
  }
  let skip = 0,
    crossings = 0;
  for (let i = 0; i < sizes.length; i++) {
    assert(skip + sizes[i] <= 1020);
    const offset = i * 512;
    object.writeUInt16LE(skip, offset);
    const group = fill(i);
    group.copy(
      object,
      offset + 2 + skip,
      0,
      Math.min(group.length, 510 - skip),
    );
    skip = Math.max(0, skip + group.length - 510);
    if (skip) {
      crossings++;
      group.copy(object, offset + 514, group.length - skip);
    }
  }
  for (let i = 0; i < sizes.length; i++) {
    const body = Uint8Array.from(object.subarray(512 * i, 512 * i + 1024));
    assert(fill(i).equals(payload(body).subarray(0, sizes[i])));
  }
  console.log(part, sizes.length, object.length, crossings);
}
