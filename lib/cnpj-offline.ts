import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { criarClienteCnpj } from "./cnpj-exists";

const names = [
  "cnpj.bitmap",
  "cnpj-ativas.bitmap",
  "filiais.bin",
  "filiais-ativas.bin",
];
const bitmapSize = 12500000,
  directory = 400004;
const magic = "CNPJBR01";
const headerSize = 8 + 4 * 4 + 32;
const maxBranches = 20_000_000;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Índices ou pacote CNPJ inconsistentes");
}
function put(bytes: number[], n: number) {
  while (n >= 128) {
    bytes.push((n & 127) | 128);
    n >>>= 7;
  }
  bytes.push(n);
}
function reader(bytes: Buffer) {
  let i = 0;
  return {
    more: () => i < bytes.length,
    position: () => i,
    read() {
      let value = 0;
      for (let factor = 1; factor <= 128 ** 3; factor *= 128) {
        check(i < bytes.length);
        const b = bytes[i++];
        value += (b & 127) * factor;
        if (b < 128) return value;
      }
      throw Error("Inteiro inválido no pacote");
    },
  };
}

// Dense activity mask in the order of the set bits in the full bitmap.
function activity(base: Buffer, active: Buffer, encode: boolean) {
  check(base.length === bitmapSize);
  const out = Buffer.alloc(bitmapSize);
  let n = 0;
  for (let i = 0; i < base.length; i++) {
    if (encode) check(!(active[i] & ~base[i]));
    for (let bits = base[i]; bits; bits &= bits - 1) {
      const flag = bits & -bits;
      if (encode) {
        if (active[i] & flag) out[n >> 3] |= 1 << (n & 7);
      } else if (active[n >> 3] & (1 << (n & 7))) out[i] |= flag;
      n++;
    }
  }
  if (!encode) check(active.length === Math.ceil(n / 8));
  return encode ? out.subarray(0, Math.ceil(n / 8)) : out;
}

function encodeBranches(full: Buffer, active: Buffer) {
  const count = (full.length - directory) / 3;
  check(Number.isInteger(count) && count >= 0 && count <= maxBranches);
  const mask = Buffer.alloc(Math.ceil(count / 8));
  const roots: number[] = [],
    starts: number[] = [],
    lengths: number[] = [];
  let start = -1,
    last = -1,
    previousRoot = 0;
  function flush() {
    if (start < 0) return;
    const root = Math.floor(start / 10000);
    put(roots, root - previousRoot);
    put(starts, (start % 10000) - 2);
    put(lengths, last - start);
    previousRoot = root;
  }
  let i = directory,
    j = directory;
  for (let prefix = 0; prefix < 100000; prefix++) {
    check(
      full.readUInt32LE(prefix * 4) === i &&
        active.readUInt32LE(prefix * 4) === j,
    );
    const end = full.readUInt32LE(prefix * 4 + 4),
      stop = active.readUInt32LE(prefix * 4 + 4);
    check(end >= i && end <= full.length && stop >= j && stop <= active.length);
    for (; i < end; i += 3) {
      const value = full.readUIntLE(i, 3);
      const key = prefix * 1e7 + value;
      check(value < 1e7 && value % 10000 >= 2 && key > last);
      if (key !== last + 1) {
        flush();
        start = key;
      }
      last = key;
      if (j < stop && active.readUIntLE(j, 3) === value) {
        const index = (i - directory) / 3;
        mask[index >> 3] |= 1 << (index & 7);
        j += 3;
      }
    }
    check(i === end && j === stop);
  }
  check(i === full.length && j === active.length);
  flush();
  const sizes: number[] = [];
  put(sizes, roots.length);
  put(sizes, starts.length);
  return [
    Buffer.concat([sizes, roots, starts, lengths].map((x) => Buffer.from(x))),
    mask,
  ];
}

function checksum(data: Buffer) {
  return new Bun.CryptoHasher("sha256")
    .update(data.subarray(0, 24))
    .update(data.subarray(headerSize))
    .digest();
}

export async function empacotarCnpj(source: string, file: string) {
  const [base, active, all, branches] = await Promise.all(
    names.map(async (name) =>
      Buffer.from(await Bun.file(join(source, name)).arrayBuffer()),
    ),
  );
  check(active.length === bitmapSize);
  const parts = [
    base,
    activity(base, active, true),
    ...encodeBranches(all, branches),
  ];
  const header = Buffer.alloc(headerSize);
  header.write(magic);
  const compressed = parts.map((part, i) => {
    const bytes = brotliCompressSync(part, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: part.length,
        [constants.BROTLI_PARAM_LGWIN]: Math.max(
          10,
          Math.min(24, Math.ceil(Math.log2(part.length + 16))),
        ),
      },
    });
    header.writeUInt32LE(bytes.length, 8 + 4 * i);
    return bytes;
  });
  const bundle = Buffer.concat([header, ...compressed]);
  checksum(bundle).copy(bundle, 24);
  await Bun.write(file, bundle);
  return bundle.length;
}

function decodeBranches(runs: Buffer, mask: Buffer) {
  const header = reader(runs);
  const nr = header.read(),
    ns = header.read();
  const cursor = header.position();
  check(cursor + nr + ns <= runs.length);
  const roots = reader(runs.subarray(cursor, cursor + nr));
  const starts = reader(runs.subarray(cursor + nr, cursor + nr + ns));
  const lengths = reader(runs.subarray(cursor + nr + ns));
  const capacity = directory + mask.length * 8 * 3;
  const full = Buffer.alloc(capacity),
    active = Buffer.alloc(capacity);
  let root = 0,
    previous = -1,
    prefix = 0,
    n = 0,
    j = directory;
  function fill(end: number) {
    while (prefix <= end) {
      full.writeUInt32LE(directory + 3 * n, prefix * 4);
      active.writeUInt32LE(j, prefix * 4);
      prefix++;
    }
  }
  while (roots.more()) {
    root += roots.read();
    const first = starts.read() + 2,
      last = first + lengths.read();
    check(root < 1e8 && last <= 9999 && root * 10000 + first > previous);
    previous = root * 10000 + last;
    fill(Math.floor(root / 1000));
    for (let order = first; order <= last; order++) {
      check(n < mask.length * 8);
      const value = (root % 1000) * 10000 + order;
      full.writeUIntLE(value, directory + 3 * n, 3);
      if (mask[n >> 3] & (1 << (n & 7))) {
        active.writeUIntLE(value, j, 3);
        j += 3;
      }
      n++;
    }
  }
  check(!starts.more() && !lengths.more() && Math.ceil(n / 8) === mask.length);
  fill(100000);
  return [full.subarray(0, directory + 3 * n), active.subarray(0, j)];
}

export async function instalarCnpj(file: string, output: string) {
  const bundle = Buffer.from(await Bun.file(file).arrayBuffer());
  check(
    bundle.length >= headerSize &&
      bundle.toString("ascii", 0, 8) === magic &&
      checksum(bundle).equals(bundle.subarray(24, headerSize)),
  );
  let pos = headerSize;
  const [base, mask, runs, orders] = [
    bitmapSize,
    bitmapSize,
    maxBranches * 10 + 8,
    maxBranches / 8,
  ].map((maxOutputLength, i) => {
    const end = pos + bundle.readUInt32LE(8 + i * 4);
    check(end > pos && end <= bundle.length);
    const bytes = brotliDecompressSync(bundle.subarray(pos, end), {
      maxOutputLength,
    });
    pos = end;
    return bytes;
  });
  check(pos === bundle.length);
  const data = [
    base,
    activity(base, mask, false),
    ...decodeBranches(runs, orders),
  ];
  await mkdir(dirname(output), { recursive: true });
  const temp = await mkdtemp(join(dirname(output), ".cnpj-"));
  try {
    for (const [i, name] of names.entries())
      await Bun.write(join(temp, name), data[i]);
    await rename(temp, output);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export function criarClienteCnpjLocal(dir: string, ativas = false) {
  return criarClienteCnpj(
    join(dir, ativas ? "cnpj-ativas.bitmap" : "cnpj.bitmap"),
    async (file, init) => {
      const range = (init.headers as Record<string, string>).Range;
      const [start, end] = range.slice(6).split("-").map(Number);
      return new Response(Bun.file(file).slice(start, end + 1), {
        status: 206,
      });
    },
  );
}

if (import.meta.main) {
  const [action, source, target, flag, ...extra] = Bun.argv.slice(2);
  if (
    !source ||
    !target ||
    extra.length ||
    (flag && (action !== "consultar" || flag !== "--ativas"))
  )
    throw Error(
      "Use empacotar <diretório> <pacote>, instalar <pacote> <diretório> ou consultar <diretório> <cnpj> [--ativas]",
    );
  if (action === "empacotar") console.log(await empacotarCnpj(source, target));
  else if (action === "instalar") await instalarCnpj(source, target);
  else if (action === "consultar")
    console.log(await criarClienteCnpjLocal(source, !!flag).exists(target));
  else throw Error("Comando desconhecido");
}
