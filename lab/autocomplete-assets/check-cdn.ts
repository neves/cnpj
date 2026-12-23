import assert from "node:assert/strict";
import { criarClienteCnpj as legacy } from "cnpj-client";

const url = "https://cdn.cnpjs.workers.dev/client.js";
const response = await fetch(url);
assert.equal(response.status, 200);
assert.equal(response.headers.get("access-control-allow-origin"), "*");
assert.match(response.headers.get("content-type") ?? "", /javascript/);
const source = await response.text();
assert.equal(source, await Bun.file("../cnpj-client/.cdn/client.js").text());
const { criarClienteCnpj } = await import(
  "../../../cnpj-client/.cdn/client.js"
);
let calls = 0;
const current = criarClienteCnpj({
  fetch: async (url: string, options: RequestInit) => {
    calls++;
    assert.equal(new URL(url).hostname, "autocomplete-v2.cnpjs.workers.dev");
    const res = await fetch(url, options);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    return res;
  },
});
const original = legacy();
for (const id of ["00000000000191", "00000000E08G12"]) {
  const row = await current.buscarCnpj(id);
  assert(row);
  assert.deepEqual(row, await original.buscarCnpj(id));
}
assert.equal(calls, 2);
console.log("Public ESM matches local build. C1 and C2 agree on both samples.");
