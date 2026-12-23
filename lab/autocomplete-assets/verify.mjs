import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { bitmapBytes, day, digits, epoch, files, prefix } from "./format.mjs";
import { cutoff, dict } from "./encode.mjs";

const pad = (n, l) => String(n).padStart(l, "0");
const flag = (x) => [0, 1, null][x];
function decode(file, buf, mode) {
  const old = mode === "12",
    fixed = mode === "7",
    plain = old || fixed || mode === "bitmap";
  const cols = !plain && mode !== "prefix",
    inline = mode === "inline" || mode.startsWith("split");
  const n = buf.readUInt16LE(), keys = [];
  let h = 2;
  if (!old && !fixed) {
    const count = buf.readUInt16LE(2);
    for (let q = 0; q < 5000; q++) {
      if (buf[4 + (q >> 3)] & (1 << (q % 8))) keys.push([q, 1]);
    }
    assert.equal(keys.length, count);
    h = 4 + bitmapBytes;
    while (keys.length < n) {
      const v = buf.readUIntLE(h, 5);
      h += 5;
      keys.push([Math.floor(v / 2 ** 21), v % 2 ** 21]);
    }
  }
  const width = old ? 12 : fixed ? 7 : plain ? 5 : inline ? 8 : 6;
  const lengths = h + width * n;
  let cursor = lengths + (cols ? 5 * n : 0), previous = 0;
  const read = (len) => {
    if (!len) return null;
    if (len === 255) {
      cursor += 4;
      return pad(buf.readUInt32LE(cursor - 4), 8);
    }
    const s = buf.toString("utf8", cursor, cursor + len - 1);
    cursor += len - 1;
    return s;
  };
  const strings = Array.from({ length: n }, () => []);
  if (cols) {
    for (let k = 0; k < 5; k++) {
      for (let i = 0; i < n; i++) {
        strings[i].push(read(buf[lengths + n * k + i]));
      }
    }
  }
  const decoded = new Map();
  for (let i = 0; i < n; i++) {
    const a = h + i * width;
    let [q, o] = keys[i] ?? [];
    let id, d, j, c, p, f, pre = false;
    if (old) {
      let bits = (BigInt(buf.readUInt32LE(a + 8)) << 64n) |
        buf.readBigUInt64LE(a);
      function pop(size) {
        const v = Number(BigInt.asUintN(size, bits));
        bits >>= BigInt(size);
        return v;
      }
      f = pop(4);
      c = pop(11);
      f += 16 * pop(1);
      d = pop(16);
      j = pop(7);
      p = pop(2);
      const dv = pop(7), ord = pop(21), root = pop(27);
      id = pad(root, 8) + pad(ord.toString(36).toUpperCase(), 4) + pad(dv, 2);
    } else if (plain) {
      const bits = buf.readUIntLE(a, 5);
      f = bits & 31;
      p = (bits >> 5) & 3;
      c = (bits >> 7) & 2047;
      j = (bits >> 18) & 127;
      const value = Math.floor(bits / 2 ** 25);
      d = value === 32767
        ? 65535
        : value === 32766
        ? buf.readUIntLE(cursor, 3)
        : value + cutoff;
      if (value === 32766) cursor += 3;
      if (fixed) {
        const z = buf.readUInt16LE(a + 5);
        q = z >> 1;
        o = z & 1 ? buf.readUIntLE(cursor, 3) : 1;
        if (z & 1) cursor += 3;
      }
    } else {
      const get = (k) => buf[cols ? h + k * n + i : a + k];
      d = get(0) + get(1) * 256;
      if (mode.endsWith("delta")) previous = d = (previous + d) & 65535;
      f = get(2) & 31;
      p = (get(2) >> 5) & 3;
      pre = get(2) & 128;
      j = inline ? get(3) + 256 * get(4) : get(3);
      c = inline
        ? get(5) + get(6) * 256 + get(7) * 65536
        : get(4) + get(5) * 256;
      if (mode.startsWith("split")) {
        c = (get(5) + get(6) * 256 + (get(7) >> 7) * 65536) * 100 +
          (get(7) & 127);
      }
    }
    if (!old) {
      const root = q * files +
        ((file - 7919 * (o - 1)) % files + files) % files;
      id = digits(pad(root, 8) + pad(o.toString(36).toUpperCase(), 4));
    }
    if (!cols) {
      for (let k = 0; k < 5; k++) strings[i].push(read(buf[cursor++]));
    }
    const [name, alias, cep, number, extra] = strings[i];
    const date = d === 65535
      ? null
      : new Date(epoch + d * day).toISOString().slice(0, 10).replaceAll(
        "-",
        "",
      );
    decoded.set(id, [
      id,
      pre ? prefix(id) + name : name,
      dict[0].slice(2 * p, 2 * p + 2),
      inline ? pad(j, 4) : dict[1].slice(4 * j, 4 * j + 4),
      date,
      String(1 + (f >> 4)),
      inline ? pad(c, 7) : dict[2].slice(7 * c, 7 * c + 7),
      alias,
      cep,
      number,
      extra,
      flag((f >> 2) & 3),
      flag(f & 3),
    ]);
  }
  assert.equal(cursor, buf.length);
  assert.equal(decoded.size, n);
  return decoded;
}
for (const name of process.argv.slice(2)) {
  const [mode, codec] = name.split("-");
  const files = readFileSync(name + "/sizes.csv", "utf8").trim().split("\n")
    .slice(1);
  let total = 0;
  for (const line of files) {
    const file = +line.split(",")[0];
    const b = readFileSync(name + "/" + file + ".bin");
    const rows = decode(
      file,
      (codec === "gzip" || codec.startsWith("lib"))
        ? gunzipSync(b)
        : brotliDecompressSync(b),
      mode,
    );
    for (const s of readFileSync(file + ".jsonl", "utf8").trim().split("\n")) {
      const r = JSON.parse(s);
      assert.deepEqual(rows.get(r[0]), r);
      rows.delete(r[0]);
      total++;
    }
    assert.equal(rows.size, 0);
  }
  console.log(name, files.length, total, "OK");
}
