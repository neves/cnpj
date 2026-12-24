#!/usr/bin/env bun
//MISE description="Consulta uma raiz numérica no bitmap"
//MISE alias="check-cnpj-bitmap"
//USAGE arg "<bitmap>" help="Caminho de cnpj.bitmap"
//USAGE arg "<cnpj>" help="Raiz ou CNPJ com 8 ou 14 dígitos, com ou sem pontuação"

import { startTask, phase } from "../../lib/core/log.ts";

startTask("raizes:consultar");
const usage =
  "Usage: mise run raizes:consultar BITMAP_FILE CNPJ\nAccepts an 8-digit root or a 14-digit CNPJ, formatted or unformatted. Exit 0 if present, 1 if absent, 2 on input or file errors.";

async function main() {
  const args = Bun.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args.length !== 2 || args.some((arg) => arg.startsWith("--"))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }

  const [path, rawCnpj] = args;
  const cnpj = rawCnpj.trim().replace(/[./-]/g, "");
  if (!/^\d{8}(?:\d{6})?$/.test(cnpj)) {
    console.error(
      "CNPJ must contain an 8-digit root or a 14-digit numeric CNPJ.",
    );
    process.exitCode = 2;
    return;
  }

  const file = Bun.file(path);
  if (file.size !== 12_500_000) {
    console.error(
      `Expected a 12,500,000-byte bitmap; got ${file.size} bytes: ${path}`,
    );
    process.exitCode = 2;
    return;
  }

  const root = cnpj.slice(0, 8);
  const value = Number(root);
  const end = phase("bitmap.read", { bytes: file.size });
  const bitmap = await file.bytes();
  end();
  const present = (bitmap[Math.floor(value / 8)] & (1 << (value % 8))) !== 0;
  console.log(`${present ? "PRESENTE" : "AUSENTE"}: raiz ${root} em ${path}`);
  if (!present) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error("FAIL", error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
