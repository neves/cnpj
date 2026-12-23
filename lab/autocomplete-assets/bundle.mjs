import { gzipSync } from "node:zlib";
import { dict } from "./encode.mjs";
function delta(s, w) {
  let prev = 0, encoded = "";
  for (let i = 0; i < s.length; i += w) {
    const value = +s.slice(i, i + w);
    let diff = value - prev;
    prev = value;
    do {
      encoded += String.fromCharCode(48 + (diff & 31) + (diff >= 32 ? 32 : 0));
      diff >>= 5;
    } while (diff);
  }
  return encoded;
}
for (const name of process.argv.slice(2)) {
  const [mode, codec, kind] = name.split("-");
  if (
    !["12", "7", "bitmap", "columns", "delta", "split", "splitdelta"].includes(
      mode,
    )
  ) throw Error("Formato sem client: " + mode);
  const inline = mode.startsWith("split"), packed = kind !== "raw";
  const define = {
    INLINE: inline,
    PACKED: packed,
    BITMAP: !["12", "7"].includes(mode),
    LEGACY: mode === "12",
    COLUMNS: ["delta", "columns", "split", "splitdelta"].includes(mode),
    DELTA: mode.endsWith("delta"),
    CODEC: (codec === "gzip" || codec.startsWith("lib")) ? "gzip" : "brotli",
    PORTE: dict[0],
    NATURE: inline ? "" : packed ? delta(dict[1], 4) : dict[1],
    ACTIVITY: inline ? "" : packed ? delta(dict[2], 7) : dict[2],
  };
  const result = await Bun.build({
    entrypoints: [import.meta.dir + "/client.mjs"],
    target: "browser",
    minify: true,
    define: Object.fromEntries(
      Object.entries(define).map(([k, v]) => [k, JSON.stringify(v)]),
    ),
  });
  if (!result.success) throw result.logs;
  const src = await result.outputs[0].text();
  await Bun.write(name + ".mjs", src);
  console.log(name, Buffer.byteLength(src), gzipSync(src, { level: 9 }).length);
}
