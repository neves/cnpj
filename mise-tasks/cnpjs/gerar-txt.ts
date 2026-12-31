#!/usr/bin/env bun
//MISE description="Gera data/cnpjs-branches.txt, data/cnpjs.txt, data/cnpjs-branches-active.txt e data/cnpjs-active.txt a partir de estabelecimentos.sqlite"
//MISE alias="export-cnpjs-txt"
//USAGE arg "[mes]" default="2026-12" help="Competência no formato YYYY-MM"
//USAGE arg "[sqlite]" help="Caminho opcional para estabelecimentos.sqlite"
import { closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";

const CHUNK_SIZE = 1 << 20; // 1 MiB

const [month = "2026-12", sqliteArg, ...extra] = Bun.argv.slice(2);
if (extra.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
  console.error("Usage: mise run cnpjs:gerar-txt [YYYY-MM] [SQLITE]");
  process.exit(2);
}

const project = resolve(import.meta.dir, "../..");
const compactMonth = month.replace("-", "");
const defaultCandidates = [
  join(project, "data", "sqlite", month, "estabelecimentos.sqlite"),
  join(project, "tmp", `json-lab-${compactMonth}`, "estabelecimentos.sqlite"),
];
const sourceDb = sqliteArg
  ? resolve(project, sqliteArg)
  : defaultCandidates.find((p) => existsSync(p));

if (!sourceDb || !existsSync(sourceDb)) {
  console.error(
    `estabelecimentos.sqlite não encontrado para ${month}. Verificado:\n` +
      defaultCandidates.map((p) => `  - ${p}`).join("\n"),
  );
  process.exit(1);
}

const dataDir = join(project, "data");
mkdirSync(dataDir, { recursive: true });

class BufferedWriter {
  finalPath: string;
  partialPath: string;
  fd: number;
  buf = new Uint8Array(CHUNK_SIZE);
  pos = 0;
  count = 0;

  constructor(name: string) {
    this.finalPath = join(dataDir, name);
    this.partialPath = `${this.finalPath}.${process.pid}.tmp`;
    this.fd = openSync(this.partialPath, "w");
  }

  writeLine(bytes: Uint8Array, start: number, len: number) {
    if (this.pos + len + 1 > CHUNK_SIZE) this.flush();
    this.buf.set(bytes.subarray(start, start + len), this.pos);
    this.pos += len;
    this.buf[this.pos++] = 10;
    this.count++;
  }

  flush() {
    if (this.pos === 0) return;
    let written = 0;
    while (written < this.pos) {
      written += writeSync(this.fd, this.buf, written, this.pos - written);
    }
    this.pos = 0;
  }

  commit() {
    this.flush();
    closeSync(this.fd);
    renameSync(this.partialPath, this.finalPath);
    console.log(`${this.finalPath} (${this.count.toLocaleString("en-US")} CNPJs)`);
  }

  abort() {
    try {
      closeSync(this.fd);
    } catch {}
    try {
      rmSync(this.partialPath, { force: true });
    } catch {}
  }
}

const numericFilter =
  "typeof(cnpj_basico) IN ('integer', 'text') " +
  "AND typeof(cnpj_ordem) IN ('integer', 'text') " +
  "AND typeof(cnpj_dv) IN ('integer', 'text') " +
  "AND cnpj_basico NOT GLOB '*[^0-9]*' " +
  "AND cnpj_ordem NOT GLOB '*[^0-9]*' " +
  "AND cnpj_dv NOT GLOB '*[^0-9]*'";

const sql =
  `SELECT printf('%08d%04d%02d%d', cnpj_basico, cnpj_ordem, cnpj_dv, situacao_cadastral = '02') ` +
  `FROM estabelecimentos WHERE ${numericFilter} ` +
  `ORDER BY cnpj_basico, cnpj_ordem, cnpj_dv;`;

const writers = [
  new BufferedWriter("cnpjs-branches.txt"),
  new BufferedWriter("cnpjs.txt"),
  new BufferedWriter("cnpjs-branches-active.txt"),
  new BufferedWriter("cnpjs-active.txt"),
];
const [branchesWriter, rootsWriter, branchesActiveWriter, rootsActiveWriter] = writers;

const lastRoot = new Uint8Array(8);
let hasLastRoot = false;
const lastActiveRoot = new Uint8Array(8);
let hasLastActiveRoot = false;

function sameRoot(a: Uint8Array, offset: number, b: Uint8Array) {
  for (let i = 0; i < 8; i++) {
    if (a[offset + i] !== b[i]) return false;
  }
  return true;
}

const proc = Bun.spawn(
  ["sqlite3", "-init", "/dev/null", "-readonly", "-batch", "-bail", "-noheader", "-list", sourceDb, sql],
  { stdout: "pipe", stderr: "inherit" },
);

try {
  const reader = proc.stdout.getReader();
  let carry = new Uint8Array(0);

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    let chunk = value;
    if (carry.length > 0) {
      const merged = new Uint8Array(carry.length + value.length);
      merged.set(carry, 0);
      merged.set(value, carry.length);
      chunk = merged;
      carry = new Uint8Array(0);
    }

    let lineStart = 0;
    while (lineStart + 16 <= chunk.length) {
      // Each line is 14 digits + 1 active flag ('0'|'1') + '\n' = 16 bytes
      if (chunk[lineStart + 15] !== 10) {
        const nl = chunk.indexOf(10, lineStart);
        if (nl === -1) break;
        lineStart = nl + 1;
        continue;
      }

      const active = chunk[lineStart + 14] === 49; // '1'
      branchesWriter.writeLine(chunk, lineStart, 14);

      if (!hasLastRoot || !sameRoot(chunk, lineStart, lastRoot)) {
        rootsWriter.writeLine(chunk, lineStart, 8);
        lastRoot.set(chunk.subarray(lineStart, lineStart + 8), 0);
        hasLastRoot = true;
      }

      if (active) {
        branchesActiveWriter.writeLine(chunk, lineStart, 14);
        if (!hasLastActiveRoot || !sameRoot(chunk, lineStart, lastActiveRoot)) {
          rootsActiveWriter.writeLine(chunk, lineStart, 8);
          lastActiveRoot.set(chunk.subarray(lineStart, lineStart + 8), 0);
          hasLastActiveRoot = true;
        }
      }

      lineStart += 16;
    }

    if (lineStart < chunk.length) {
      carry = chunk.slice(lineStart);
    }
  }

  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    throw new Error(`sqlite3 falhou com código ${exitCode}`);
  }

  for (const w of writers) w.commit();
} catch (error) {
  for (const w of writers) w.abort();
  throw error;
}
