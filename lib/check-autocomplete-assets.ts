import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import municipalities from "./municipios/mapa.json";
import assert from "node:assert/strict";

export function validate(dir: string) {
  const files = readdirSync(dir);
  assert.equal(files.length, 209);
  assert(readFileSync(resolve(dir, "favicon.ico")).equals(readFileSync("../cnpj-client/site/favicon.ico")));
  for (const [file, pattern] of [
    ["cnae.json", /^\d{7}$/],
    ["natureza.json", /^\d{4}$/],

    ["pais.json", /^\d{3}$/],
    ["motivo.json", /^\d{2}$/],
    ["qualificacao.json", /^\d{2}$/],
  ] as const) {
    const names = JSON.parse(readFileSync(resolve(dir, file), "utf8"));
    assert(Object.keys(names).length > 0, file);
    for (const [code, name] of Object.entries(names)) {
      assert(pattern.test(code) && typeof name === "string" && name.trim(), file + " " + code);
    }
  }
  const cities = JSON.parse(readFileSync(resolve(dir, "municipio.json"), "utf8"));
  assert.deepEqual(cities, {
    ...municipalities,
    "9707": { nome: "Exterior", uf: null, ibge: null },
  });
  assert.match(readFileSync(resolve(dir, "index.html"), "utf8"), /from "\.\/client\.js"/);
  assert(
    readFileSync(resolve(dir, "client.js")).equals(
      readFileSync("../cnpj-client/dist/index.min.js"),
    ),
    "Wrong client bundle",
  );
  assert(
    readFileSync(resolve(dir, "_headers"), "utf8").includes(
      "Access-Control-Allow-Origin: *",
    ),
  );
  let records = 0;
  for (let g = 0; g < 199; g++) {
    const folder = resolve(dir, String(g).padStart(3, "0"));
    assert.equal(readdirSync(folder).length, 100);
    for (let i = 0; i < 100; i++) {
      const path = resolve(folder, String(i).padStart(2, "0") + ".bin");
      const b = gunzipSync(readFileSync(path));
      assert(
        b.toString("latin1", 0, 2) === "C5" &&
          b.readUInt16LE(2) === 100 * g + i,
        "Incompatible C5 asset: " + path,
      );
      const n = b.readUInt16LE(4), primary = b.readUInt16LE(6);
      records += n;
      let bits = 0;
      for (let k = 8; k < 637; k++) {
        for (let v = b[k]; v; v &= v - 1) bits++;
      }
      assert.equal(bits, primary, path);
      assert.equal(b[636] & 0xfc, 0, path);
      const start = 637 + 5 * (n - primary);
      let end = start + 13 * n;
      assert(primary <= n && primary <= 5026 && end <= b.length, path);
      for (let row = 0; row < n; row++) {
        const col = (k: number) => b[start + k * n + row];
        const flags = col(12), mail = col(11);
        assert((col(2) & 7) <= 4 && mail < 128 && (flags & 31) < 10, path);
        assert((mail && !(mail & 64)) || !(flags & 31), path);
        assert(col(4) + 256 * col(5) + 65536 * col(6) < 10000000, path);
        end += col(7) + col(8) + col(9) + col(10) + (mail & 63) +
          (flags & 32 ? 8 : 0) + (flags & 64 ? 10 : 0) + (flags & 128 ? 10 : 0);
      }
      assert.equal(end, b.length, path);
    }
  }
  console.log(`19,900 C5 assets verified, ${records} records`);
}
if (import.meta.main) {
  const config = JSON.parse(
    readFileSync("wrangler.autocomplete.jsonc", "utf8"),
  );
  assert.equal(config.name, "autocomplete");
  validate(resolve(config.assets.directory));
}
