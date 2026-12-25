import { Database } from "bun:sqlite";
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export function buildIndex(source: string, output: string, activeOnly = false) {
  using db = new Database(source, { readonly: true });
  const suffix = activeOnly ? "-ativas" : "";
  const filter = activeOnly ? "WHERE situacao_cadastral = '02'" : "";
  const bits = Buffer.alloc(12_500_000);
  const directory = Buffer.alloc(100_001 * 4);
  const chunks = [directory];
  let primary = 0,
    branches = 0,
    skipped = 0,
    next = 0,
    last = -1;
  let chunk = Buffer.alloc(300_000);
  let used = 0;

  function fillOffsets(prefix: number) {
    while (next <= prefix)
      directory.writeUInt32LE(directory.length + branches * 3, next++ * 4);
  }

  // The snapshot's primary key already orders the records by root and order.
  const rows = db.query<{ root: number | string; ord: number | string }, []>(
    `SELECT cnpj_basico AS root, cnpj_ordem AS ord FROM estabelecimentos ${filter} ORDER BY cnpj_basico, cnpj_ordem`,
  );
  for (const { root, ord } of rows.iterate()) {
    if ((typeof root === "string" && /[^0-9]/.test(root)) ||
        (typeof ord === "string" && /[^0-9]/.test(ord))) {
      skipped++;
      continue;
    }
    if (typeof root !== "number" || !Number.isInteger(root) || root < 0 || root >= 1e8)
      throw Error(`Invalid numeric root: ${root}`);
    if (
      typeof ord !== "number" ||
      !Number.isInteger(ord) ||
      ord < 1 ||
      ord > 9999
    )
      throw Error(`Invalid order: ${ord}`);
    const key = root * 10000 + ord;
    if (key === last) continue;
    last = key;
    if (ord === 1) {
      bits[root >> 3] |= 1 << (root & 7);
      primary++;
      continue;
    }
    fillOffsets(Math.floor(root / 1000));
    if (used === chunk.length) {
      chunks.push(chunk);
      chunk = Buffer.alloc(chunk.length);
      used = 0;
    }
    used = chunk.writeUIntLE(key % 10000000, used, 3);
    branches++;
  }
  if (last < 0) throw Error("Empty numeric snapshot");
  fillOffsets(100000);
  chunks.push(chunk.subarray(0, used));

  mkdirSync(dirname(output), { recursive: true });
  const temp = mkdtempSync(join(dirname(output), ".cnpj-"));
  try {
    writeFileSync(join(temp, `cnpj${suffix}.bitmap`), bits);
    writeFileSync(join(temp, `filiais${suffix}.bin`), Buffer.concat(chunks));
    renameSync(temp, output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return { primary, branches, skipped };
}

if (import.meta.main) {
  const [source, output, flag, ...extra] = Bun.argv.slice(2);
  if (!source || !output)
    throw Error("Expected estabelecimentos.sqlite and output directory");
  if (extra.length || (flag !== undefined && flag !== "--ativas"))
    throw Error("Expected --ativas");
  console.log(buildIndex(source, output, flag === "--ativas"));
}
