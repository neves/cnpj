#!/usr/bin/env bun
//MISE description="Check whether a numeric CNPJ is present in a root bitmap"
//USAGE arg "<bitmap>" help="Path to the 12,500,000-byte CNPJ root bitmap"
//USAGE arg "<cnpj>" help="Numeric CNPJ with 8 or 14 digits; punctuation is optional"

const usage =
  "Usage: bun mise-tasks/check-cnpj-bitmap.ts BITMAP_FILE CNPJ\nAccepts an 8-digit root or a 14-digit CNPJ, formatted or unformatted. Exit 0 if present, 1 if absent, 2 on input or file errors.";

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
  const bitmap = await file.bytes();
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
