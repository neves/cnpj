import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";

export function validate(dir: string) {
  const files = readdirSync(dir);
  assert.equal(files.length, 201);
  assert(
    readFileSync(resolve(dir, "_headers"), "utf8").includes(
      "Access-Control-Allow-Origin: *",
    ),
  );
  for (let g = 0; g < 200; g++) {
    const folder = resolve(dir, String(g).padStart(3, "0"));
    assert.equal(readdirSync(folder).length, 100);
    for (let i = 0; i < 100; i++) {
      const path = resolve(folder, String(i).padStart(2, "0") + ".bin");
      const b = gunzipSync(readFileSync(path));
      assert(
        b.toString("latin1", 0, 2) === "C2" &&
          b.readUInt16LE(2) === 100 * g + i,
        "Incompatible C2 asset: " + path,
      );
      const n = b.readUInt16LE(4), primary = b.readUInt16LE(6);
      const lens = 633 + 5 * (n - primary) + 9 * n;
      let end = lens + 5 * n;
      assert(primary <= n && primary <= 5000 && end <= b.length, path);
      for (let k = lens; k < lens + 5 * n; k++) end += Math.max(0, b[k] - 1);
      assert.equal(end, b.length, path);
    }
  }
  console.log("20,000 C2 assets verified");
}
if (import.meta.main) {
  const config = JSON.parse(
    readFileSync("wrangler.autocomplete.jsonc", "utf8"),
  );
  assert.equal(config.name, "autocomplete-v2");
  validate(resolve(config.assets.directory));
}
