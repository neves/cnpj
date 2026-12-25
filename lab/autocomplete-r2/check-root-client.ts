import assert from "node:assert/strict";
import { criarClienteCnpj } from "../../../cnpj-client/src/autocomplete.ts";
import { digits } from "../autocomplete-assets/format.mjs";

const [bundle, base, folder] = Bun.argv.slice(2);
if (!bundle || !base || !folder) throw Error("Expected bundle, base URL and local object directory");
const { criarAutocompleteR2 } = await import(new URL(bundle, `file://${process.cwd()}/`).href);
const nativeFetch = globalThis.fetch;
const baseline = criarClienteCnpj({
  fetch: async url => {
    const path = new URL(url);
    const kind = path.hostname.startsWith("inativos.") ? "inativos" : "ativos";
    const file = Bun.file(`data/exports/${kind}-2026-12/assets${path.pathname}`);
    return new Response(file);
  },
});

const firstKeys = new Map<string, string>();
for (const phase of base.startsWith("http:") ? ["local"] : ["first", "repeat"]) {
  const nonce = crypto.randomUUID();
  for (const [name, id] of [
    ["active", "00000000000191"],
    ["inactive", "00000002000180"],
    ["active branch", "00000000000272"],
    ["inactive branch", "00000013000241"],
    ["absent branch", digits("000000020002")],
  ]) {
    let requests = 0, resultStatus = "", cache: string | null = null;
    const lookup = criarAutocompleteR2(base, async (resource: URL, init: RequestInit) => {
      requests++;
      const headers = new Headers(init.headers);
      const match = /^bytes=(\d+)-(\d+)$/.exec(headers.get("Range") ?? "")!;
      const start = Number(match[1]), end = Number(match[2]);
      assert.equal(end - start + 1, 8192);
      const expected = Bun.file(folder + resource.pathname.slice(resource.pathname.lastIndexOf("/"))).slice(start, end + 1);
      let response;
      if (phase === "local") {
        response = new Response(expected, {
          status: 206, headers: { "Content-Range": `bytes ${start}-${end}/536870912` },
        });
      } else {
        // One cache key per frame. The repeat phase reuses its first key.
        resource.searchParams.set("test", firstKeys.get(id) ?? nonce + "-" + id);
        firstKeys.set(id, resource.searchParams.get("test")!);
        headers.set("Origin", "https://autocomplete.cnpjs.workers.dev");
        response = await nativeFetch(resource, { ...init, headers, signal: AbortSignal.timeout(15_000) });
        assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
        assert.match(response.headers.get("Access-Control-Expose-Headers") ?? "", /\bContent-Range\b/i);
        assert.deepEqual(await response.clone().bytes(), await expected.bytes());
      }
      cache = response.headers.get("CF-Cache-Status");
      resultStatus = String(response.status);
      return response;
    });
    const started = performance.now();
    const actual = await lookup(id);
    const ms = +(performance.now() - started).toFixed(1);
    const reference = await baseline.buscarCnpjCompleto(id);
    assert.equal(requests, 1);
    assert.equal(actual === null, name === "absent branch");
    if (name.startsWith("inactive")) assert(actual && "situacao_cadastral" in actual);
    assert.deepEqual(actual, reference);
    console.log(JSON.stringify({ phase, name, id, requests, bytes: 8192, http: resultStatus, cache, ms }));
  }
}
