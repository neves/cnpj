import { gzipSync } from "node:zlib";
import { resolve } from "node:path";

import assert from "node:assert/strict";
const dir = resolve("tmp/range-cep");
const month = Bun.argv[2] ?? "2026-12";
assert(/^\d{4}-(0[1-9]|1[0-2])$/.test(month));
const { version, roots, branches, width, split, size, path, dict } =
  await Bun.file(resolve(import.meta.dir, "months", month + ".json")).json();
assert.equal(version, 1);
assert.equal(size, (roots + branches + 2) * 512);
assert.equal(width, 32 - Math.clz32(99999999 / branches));
const layout = `layout:${JSON.stringify([version, roots, branches, width, split])},size:${size},dict:Uint8Array.from(atob(${JSON.stringify(dict)}),c=>c.charCodeAt(0))`;
const data = `export default {month:"${month}",url:new URL(${JSON.stringify(path)},import.meta.url).href,${layout}};`;
async function write(name, bytes) {
  await Bun.write(dir + "/" + name + ".mjs", bytes);
  console.log(name, bytes.length, "gzip", gzipSync(bytes, { level: 9 }).length);
}
await write(month, Buffer.from(data));
for (const name of ["validate", "core", "bundle"]) {
  const bundle = name === "bundle";
  const entry = resolve(
    import.meta.dir,
    (name === "core" ? "client" : name) + ".mjs",
  );
  const result = await Bun.build({
    entrypoints: [entry],
    minify: true,
    target: "browser",
    plugins: bundle
      ? [
          {
            name: "bundle",
            setup(build) {
              build.onResolve({ filter: /\/bundle\.mjs$/ }, () => ({
                path: entry,
                namespace: "inline",
              }));
              build.onLoad({ filter: /.*/, namespace: "inline" }, () => ({
                loader: "js",
                contents: `import {criarClienteCnpj as create, validate} from "${import.meta.dir}/client.mjs";
    export {validate};
    const month={${layout}};
    export const criarClienteCnpj=url=>create(month,url);`,
              }));
            },
          },
        ]
      : [],
  });
  await write(
    bundle ? "client" : name,
    Buffer.from(await result.outputs[0].arrayBuffer()),
  );
}
