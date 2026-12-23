export interface CadastroAtivo {
  razao_social: string;
  porte: string;
  data_abertura: string | null;
  natureza_juridica: string;
  matriz_filial: "1" | "2";
  cnae_principal: string;
  nome_fantasia: string | null;
  cep: string | null;
  numero: string | null;
  complemento: string | null;
  simples: boolean | null;
  mei: boolean | null;
}
import {
  cnaes,
  dictionary,
  naturezas,
  portes,
} from "./cnpj-autocomplete-codes";

// Each character carries five bits of a delta and one continuation bit.
function expand(s: string, width: number) {
  let value = 0, codes = "", step = 1;
  for (const char of s) {
    const b = char.charCodeAt(0) - 48;
    value += (b & 31) * step;
    if (b < 32) {
      codes += String(value).padStart(width, "0");
      step = 1;
    } else step *= 32;
  }
  return codes;
}
const nature = expand(naturezas, 4), activity = expand(cnaes, 7);
const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Asset de CNPJ inválido ou incompatível");
}
function flag(n: number) {
  check(n < 3);
  return n === 2 ? null : n === 1;
}

function lookup(
  buffer: ArrayBuffer,
  id: string,
  file: number,
  q: number,
  order: number,
): CadastroAtivo | null {
  const b = new Uint8Array(buffer), view = new DataView(buffer);
  check(
    b.length >= 637 && b[0] === 67 && b[1] === 49 &&
      view.getUint16(2, true) === file &&
      view.getUint32(4, true) === dictionary,
  );
  const n = view.getUint16(8, true), primary = view.getUint16(10, true);
  // 12 header bytes, 5,000 presence bits, then five bytes per exceptional order.
  const start = 637 + 5 * (n - primary);
  check(primary <= 5000 && primary <= n && start + 11 * n <= b.length);
  let i = 0;
  if (order === 1) {
    if (!(b[12 + (q >> 3)] & (1 << (q & 7)))) return null;
    for (let j = 0; j < q; j++) i += (b[12 + (j >> 3)] >> (j & 7)) & 1;
    check(i < primary);
  } else {
    for (i = primary; i < n; i++) {
      const pos = 637 + 5 * (i - primary);
      if (
        view.getUint32(pos, true) + b[pos + 4] * 2 ** 32 === q * 2 ** 21 + order
      ) break;
    }
    if (i === n) return null;
  }
  const col = (k: number) => b[start + k * n + i];
  let days = 0;
  for (let j = 0; j <= i; j++) {
    days = (days + b[start + j] + 256 * b[start + n + j]) & 65535;
  }
  const f = col(2),
    p = ((f >> 5) & 3) * 2,
    j = col(3) * 4,
    c = (col(4) + 256 * col(5)) * 7;
  check(p < portes.length && j < nature.length && c < activity.length);
  // Length zero means null. One denotes a present, empty string.
  let lens = start + 6 * n, at = lens + 5 * n;
  const values: (string | null)[] = [];
  for (let k = 0; k < 5; k++) {
    let from = at;
    for (let r = 0; r < n; r++) {
      if (r === i) from = at;
      const len = b[lens + r];
      if (len) at += len - 1;
    }
    const len = b[lens + i];
    values.push(len ? text.decode(b.subarray(from, from + len - 1)) : null);
    lens += n;
  }
  const [name, nome_fantasia, cep, numero, complemento] = values;
  check(at === b.length && name !== null);
  const prefix = f & 128
    ? id.slice(0, 2) + "." + id.slice(2, 5) + "." + id.slice(5, 8) + " "
    : "";
  return {
    razao_social: prefix + name,
    porte: portes.slice(p, p + 2),
    natureza_juridica: nature.slice(j, j + 4),
    data_abertura: days === 65535
      ? null
      : new Date(Date.UTC(1891, 9, 23) + days * 86400000).toISOString().slice(
        0,
        10,
      ),
    matriz_filial: f & 16 ? "2" : "1",
    cnae_principal: activity.slice(c, c + 7),
    nome_fantasia,
    cep,
    numero,
    complemento,
    simples: flag((f >> 2) & 3),
    mei: flag(f & 3),
  };
}

export function criarAutocompleteCnpj(
  base: string,
  obter: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  return async function consultar(
    input: string,
  ): Promise<CadastroAtivo | null> {
    const raw = input.toUpperCase();
    if (
      !/^(?:\d{8}[0-9A-Z]{4}\d{2}|\d{2}\.\d{3}\.\d{3}\/[0-9A-Z]{4}-\d{2}|\d{12})$/
        .test(raw)
    ) throw TypeError("CNPJ inválido");
    const id = raw.replace(/[.\/-]/g, "");
    const root = +id.slice(0, 8), order = parseInt(id.slice(8, 12), 36);
    if (!order) return null;
    for (let i = 12; i < id.length; i++) {
      let sum = 0;
      for (let j = i; j--;) {
        sum += (id.charCodeAt(j) - 48) * (2 + (i - 1 - j) % 8);
      }
      if (sum * 10 % 11 % 10 !== +id[i]) return null;
    }
    const file = (root + 7919 * (order - 1)) % 20000;
    const path = String(file).padStart(5, "0");
    const res = await obter(
      base.replace(/\/$/, "") + "/" + path.slice(0, 3) + "/" + path.slice(3) +
        ".bin",
      { redirect: "error" },
    );
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel();
      throw Error("Erro HTTP no asset de CNPJ: " + res.status);
    }
    const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
    return lookup(
      await new Response(stream).arrayBuffer(),
      id,
      file,
      Math.floor(root / 20000),
      order,
    );
  };
}
