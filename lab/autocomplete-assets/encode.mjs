import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { bitmapBytes, day, digits, epoch, key, prefix } from "./format.mjs";

export const dict = JSON.parse(readFileSync("codes.json"));
const maps = dict.map((s, k) =>
  new Map(
    s.match(new RegExp(".{" + [2, 4, 7][k] + "}", "g")).map((v, i) => [v, i]),
  )
);
export const cutoff = (Date.UTC(1950, 0, 1) - epoch) / day;
export function prepare(file, rows) {
  const seen = new Set();
  return rows.map((r) => {
    const [asset, q, o] = key(r[0]);
    assert.equal(file, asset);
    assert.equal(digits(r[0].slice(0, 12)), r[0]);
    assert(o > 0 && !seen.has(r[0]));
    seen.add(r[0]);
    const s = r[4],
      d = s === null
        ? 65535
        : (Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)) - epoch) /
          day;
    const p = maps[0].get(r[2]), j = maps[1].get(r[3]), c = maps[2].get(r[6]);
    assert(p < 4 && j < 128 && c < 2048 && d >= 0 && d <= 65535);
    const vals = [1, 7, 8, 9, 10].map((k) =>
      r[k] === null ? null : Buffer.from(r[k])
    );
    const pre = r[1].startsWith(prefix(r[0]));
    return {
      q,
      o,
      r,
      p,
      j,
      c,
      d,
      pre,
      vals,
      f: ((+r[5] - 1) << 4) | ((r[11] ?? 2) << 2) | (r[12] ?? 2),
    };
  }).sort((a, b) => (a.o !== 1) - (b.o !== 1) || a.q - b.q || a.o - b.o);
}
export function encode(rows, mode) {
  const legacy = mode === "12",
    fixed = mode === "7",
    plain = legacy || fixed || mode === "bitmap";
  const columns = mode !== "prefix" && !plain;
  const inline = mode === "inline" || mode.startsWith("split");
  const width = legacy ? 12 : fixed ? 7 : plain ? 5 : inline ? 8 : 6;
  const n = rows.length, primary = rows.filter((x) => x.o === 1).length;
  const start = legacy || fixed ? 2 : 4 + bitmapBytes + (n - primary) * 5;
  const h = Buffer.alloc(start + n * width);
  h.writeUInt16LE(n);
  if (!legacy && !fixed) h.writeUInt16LE(primary, 2);
  const v = Buffer.alloc(1024 * n);
  let pos = 0;
  const lengths = Buffer.alloc(n * 5);
  const strings = Array.from({ length: 5 }, () => []);
  for (let i = 0; i < n; i++) {
    const { q, o, r, p, j, c, d, pre, vals, f } = rows[i];
    const offset = start + width * i;
    if (!legacy && !fixed) {
      if (o === 1) h[4 + (q >> 3)] |= 1 << (q & 7);
      else {
        h.writeUIntLE(
          q * 2 ** 21 + o,
          4 + bitmapBytes + 5 * (i - primary),
          5,
        );
      }
    }
    if (legacy) {
      const a = BigInt(+r[0].slice(0, 8)) * 2n ** 21n + BigInt(o);
      const b = BigInt((+r[0].slice(12) * 4 + p) * 128 + j);
      const word = ((a << 16n | b) << 32n) |
        BigInt(d * 65536 + ((f >> 4) << 15) + c * 16 + (f & 15));
      // 48 bits identification + 16 bits DV/porte/natureza + 32 bits date/flags/CNAE.
      h.writeBigUInt64LE(BigInt.asUintN(64, word), offset);
      h.writeUInt32LE(Number(word >> 64n), offset + 8);
    } else if (plain) {
      let short = d === 65535 ? 32767 : d - cutoff;
      if (short < 0 || short > 32765 && d !== 65535) {
        short = 32766;
        v.writeUIntLE(d, pos, 3);
        pos += 3;
      }
      const fields = (((short * 128 + j) * 2048 + c) * 4 + p) * 32 + f;
      h.writeUIntLE(fields, offset, 5);
      if (fixed) {
        h.writeUInt16LE(q * 2 + (o !== 1), offset + 5);
        if (o !== 1) {
          v.writeUIntLE(o, pos, 3);
          pos += 3;
        }
      }
    } else {
      const date = mode.endsWith("delta") && i
        ? (d - rows[i - 1].d) & 65535
        : d;
      const flags = p * 32 + f + (pre ? 128 : 0);
      const meta = inline
        ? [
          date,
          date >> 8,
          flags,
          +r[3],
          +r[3] >> 8,
          +r[6],
          +r[6] >> 8,
          +r[6] >> 16,
        ]
        : [date, date >> 8, flags, j, c, c >> 8];
      if (mode.startsWith("split")) {
        const main = +r[6].slice(0, 5);
        meta.splice(
          5,
          3,
          main,
          main >> 8,
          (main >> 16) * 128 + (+r[6].slice(5)),
        );
      }
      for (let k = 0; k < width; k++) {
        h[columns ? start + k * n + i : offset + k] = meta[k];
      }
    }
    for (let k = 0; k < 5; k++) {
      let value = k === 0 && pre && !plain ? vals[k].subarray(11) : vals[k];
      let len = value === null ? 0 : value.length + 1;
      assert(len < 255);
      if (k === 2 && mode === "cep" && /^\d{8}$/.test(r[8])) {
        value = Buffer.alloc(4);
        value.writeUInt32LE(+r[8]);
        len = 255;
      }
      if (columns) {
        lengths[k * n + i] = len;
        if (value) strings[k].push(value);
      } else {
        v[pos++] = len;
        if (value) pos += value.copy(v, pos);
      }
    }
  }
  return columns
    ? Buffer.concat([h, lengths, ...strings.flat()])
    : Buffer.concat([h, v.subarray(0, pos)]);
}
