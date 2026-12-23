// Bun substitutes the uppercase constants at build time. Each client reads one format.
import { bitmapBytes, day, digits, epoch, key, prefix } from "./format.mjs";

function expand(s, width) {
  let val = 0, codes = "", mul = 1;
  for (const c of s) {
    const b = c.charCodeAt(0) - 48;
    val += (b & 31) * mul;
    if (b < 32) {
      codes += String(val).padStart(width, "0");
      mul = 1;
    } else mul *= 32;
  }
  return codes;
}
const nature = INLINE ? "" : PACKED ? expand(NATURE, 4) : NATURE;
const activity = INLINE ? "" : PACKED ? expand(ACTIVITY, 7) : ACTIVITY;
const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const flag = (x) => [false, true, null][x];

function lookup(b, id, q, order) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = view.getUint16(0, true);
  const read5 = (at) => view.getUint32(at, true) + b[at + 4] * 4294967296;
  let i = 0, start = 2;
  if (BITMAP) {
    const primary = view.getUint16(2, true);
    start = 4 + bitmapBytes + (n - primary) * 5;
    if (order === 1) {
      if (!(b[4 + (q >> 3)] & (1 << (q & 7)))) return null;
      for (let j = 0; j < q; j++) i += (b[4 + (j >> 3)] >> (j & 7)) & 1;
    } else {
      for (i = primary; i < n; i++) {
        if (
          read5(4 + bitmapBytes + 5 * (i - primary)) === q * 2 ** 21 + order
        ) break;
      }
      if (i === n) return null;
    }
  }
  let f, p, nat, cnae, d, pre = false;
  const parts = [];
  if (COLUMNS) {
    const get = (k) => b[start + k * n + i];
    d = get(0) + 256 * get(1);
    if (DELTA) {
      for (let j = 0; j < i; j++) {
        d = (d + b[start + j] + 256 * b[start + n + j]) & 65535;
      }
    }
    f = get(2);
    p = (f >> 5) & 3;
    pre = f & 128;
    nat = INLINE ? get(3) + 256 * get(4) : get(3);
    cnae = INLINE
      ? (get(5) + get(6) * 256 + (get(7) >> 7) * 65536) * 100 + (get(7) & 127)
      : get(4) + 256 * get(5);
    let lens = start + n * (INLINE ? 8 : 6), at = lens + 5 * n;
    for (let k = 0; k < 5; k++) {
      let from = at;
      for (let j = 0; j < n; j++) {
        const len = b[lens + j];
        if (j === i) from = at;
        if (len) at += len - 1;
      }
      const len = b[lens + i];
      parts.push(len ? text.decode(b.subarray(from, from + len - 1)) : null);
      lens += n;
    }
    if (at !== b.length) throw Error("Tamanho inválido");
  } else {
    const width = LEGACY ? 12 : BITMAP ? 5 : 7;
    let cursor = start + n * width;
    const target = +id.slice(0, 8) * 2 ** 21 + order;
    for (let j = 0;; j++) {
      if (j === n) return null;
      const h = start + j * width;
      let match;
      if (LEGACY) {
        match = view.getUint32(h + 6, true) +
            65536 ** 2 * view.getUint16(h + 10, true) === target;
      } else {
        const v = read5(h), short = Math.floor(v / 2 ** 25);
        d = short === 32767
          ? 65535
          : short === 32766
          ? view.getUint16(cursor, true)
          : short + (Date.UTC(1950, 0, 1) - epoch) / day;
        if (short === 32766) cursor += 3;
        if (BITMAP) match = j === i;
        else {
          const k = view.getUint16(h + 5, true);
          match = (k >> 1) === q &&
            ((k & 1)
                ? view.getUint16(cursor, true) + 65536 * b[cursor + 2]
                : 1) === order;
          if (k & 1) cursor += 3;
        }
      }
      if (match) {
        if (LEGACY) {
          const x = view.getUint16(h, true), y = view.getUint16(h + 4, true);
          d = view.getUint16(h + 2, true);
          cnae = (x >> 4) & 2047;
          f = (x & 15) + 16 * (x >> 15);
          nat = y & 127;
          p = (y >> 7) & 3;
        } else {
          const x = view.getUint32(h, true);
          f = x & 31;
          p = (x >> 5) & 3;
          cnae = (x >> 7) & 2047;
          nat = (x >> 18) & 127;
        }
        for (let k = 0; k < 5; k++) {
          const len = b[cursor++];
          parts.push(
            len ? text.decode(b.subarray(cursor, cursor += len - 1)) : null,
          );
        }
        break;
      }
      for (let k = 0; k < 5; k++) cursor += b[cursor] || 1;
    }
  }
  return {
    razao_social: (pre ? prefix(id) : "") + parts[0],
    porte: PORTE.slice(2 * p, 2 * p + 2),
    natureza_juridica: INLINE
      ? String(nat).padStart(4, "0")
      : nature.slice(4 * nat, 4 * nat + 4),
    data_abertura: d === 65535
      ? null
      : new Date(epoch + day * d).toISOString().slice(0, 10),
    matriz_filial: String(1 + ((f >> 4) & 1)),
    cnae_principal: INLINE
      ? String(cnae).padStart(7, "0")
      : activity.slice(7 * cnae, 7 * cnae + 7),
    nome_fantasia: parts[1],
    cep: parts[2],
    numero: parts[3],
    complemento: parts[4],
    simples: flag((f >> 2) & 3),
    mei: flag(f & 3),
  };
}
export function criarAutocompleteCnpj(base, obter = fetch) {
  return async (input) => {
    const raw = input.toUpperCase();
    if (
      !/^(?:\d{8}[0-9A-Z]{4}\d{2}|\d{2}\.\d{3}\.\d{3}\/[0-9A-Z]{4}-\d{2}|\d{12})$/
        .test(raw)
    ) throw TypeError("CNPJ inválido");
    const id = raw.replace(/[.\/-]/g, "");
    if (id.length === 14 && digits(id.slice(0, 12)) !== id) return null;
    const [file, q, ord] = key(id);
    if (!ord) return null;
    const res = await obter(base.replace(/\/$/, "") + "/" + file + ".bin", {
      redirect: "error",
    });
    if (res.status !== 200) throw Error("Asset inválido");
    const body = res.body.pipeThrough(new DecompressionStream(CODEC));
    return lookup(
      new Uint8Array(await new Response(body).arrayBuffer()),
      id,
      q,
      ord,
    );
  };
}
