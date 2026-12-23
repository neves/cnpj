import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { materialized } from "./serve";
import { handler } from "../server";

const [dir, format] = Bun.argv.slice(2);
const keys: string[] = await Bun.file(join(dir, "..", "queries.json")).json();
const snapshot = materialized(dir, format);
const serve = handler("2026-12", snapshot.find, 100000, snapshot.render);
const start = performance.now();
let checked = 0;
const decoder = new TextDecoder();
for (const id of keys) {
  const path = join(dir, "..", "reference-named-gz-1", id.slice(0, 3), id);
  const expected = Bun.gunzipSync(await Bun.file(path).bytes());
  for (const encoding of ["gzip", "identity"]) {
    const r = serve(
      new Request("http://localhost/v1/2026-12/" + id + ".json", {
        headers: { "Accept-Encoding": encoding },
      }),
    );
    const compressed = encoding === "gzip" && format.startsWith("gz-");
    if (
      r.status !== 200 ||
      r.headers.get("Content-Encoding") !== (compressed ? "gzip" : null)
    )
      throw Error("unexpected response");
    const body = await r.bytes();
    if (
      !isDeepStrictEqual(
        JSON.parse(decoder.decode(expected)),
        JSON.parse(decoder.decode(compressed ? Bun.gunzipSync(body) : body)),
      )
    )
      throw Error("JSON mismatch");
    checked++;
  }
  if (performance.now() - start > 6000) {
    console.log({ format, checked });
    process.exit(124);
  }
}
snapshot.close();
console.log(JSON.stringify({ format, checked }));
