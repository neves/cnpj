import assert from "node:assert/strict";

const url = "https://autocomplete.cnpjs.workers.dev/client.js";
const response = await fetch(url);
assert.equal(response.status, 200);
assert.equal(response.headers.get("access-control-allow-origin"), "*");
assert.match(response.headers.get("content-type") ?? "", /javascript/);
const source = await response.text();
assert.equal(source, await Bun.file("../cnpj-client/dist/index.min.js").text());
const { criarClienteCnpj } = await import(
  "../../../cnpj-client/dist/index.min.js"
);
let calls = 0;
const current = criarClienteCnpj({
  fetch: async (url: string, options: RequestInit) => {
    calls++;
    assert.equal(new URL(url).hostname, "ativos.cnpjs.workers.dev");
    const res = await fetch(url, options);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    return res;
  },
});

for (const id of ["00000000000191", "00000000E08G12"]) {
  const row = await current.buscarCnpj(id);
  assert(row);
}
assert.equal(calls, 2);
console.log("Public ESM matches local build. Both C5 samples passed.");
const { buscarCnpjCompleto } = criarClienteCnpj();
for (const [id, status, reason, date] of [
  ["00000002000180", "04", "63", "2018-10-04"],
  ["00000003000125", "08", "71", "2008-12-31"],
]) {
  const row = await buscarCnpjCompleto(id);
  assert(row && "situacao_cadastral" in row);
  assert.equal(row?.situacao_cadastral, status);
  assert.equal(row?.motivo_situacao_cadastral, reason);
  assert.equal(row?.data_situacao_cadastral, date);
}
console.log("Both C6 samples passed.");
