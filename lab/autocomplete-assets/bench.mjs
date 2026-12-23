import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { encode, prepare } from "./encode.mjs";
const [mode, codec = "gzip"] = process.argv.slice(2);
const dir = mode + "-" + codec;
mkdirSync(dir, { recursive: true });
const output = dir + "/sizes.csv";
writeFileSync(output, "file,records,bytes\n");
const files = readFileSync("files.csv", "utf8").trim().split("\n").slice(1)
  .filter((x) => x.endsWith(",1")).map((x) => +x.split(",")[0]);
for (const file of files) {
  const rows = prepare(
    file,
    readFileSync(file + ".jsonl", "utf8").trim().split("\n").map((x) =>
      JSON.parse(x)
    ),
  );
  const b = encode(rows, mode);
  const z = codec === "gzip"
    ? gzipSync(b, { level: 9 })
    : brotliCompressSync(b, {
      params: { [constants.BROTLI_PARAM_QUALITY]: +codec },
    });
  writeFileSync(dir + "/" + file + ".bin", z);
  appendFileSync(output, [file, rows.length, z.length].join(",") + "\n");
}
