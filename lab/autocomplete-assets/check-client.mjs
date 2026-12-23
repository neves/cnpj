import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { digits } from "./format.mjs";
import { prepare } from "./encode.mjs";
const names = process.argv.slice(2);
const list = readFileSync("files.csv", "utf8").trim().split("\n").slice(1)
  .filter((x) => x.endsWith(",1")).map((x) => +x.split(",")[0]);
function expected(
  [
    id,
    razao_social,
    porte,
    natureza_juridica,
    s,
    matriz_filial,
    cnae_principal,
    nome_fantasia,
    cep,
    numero,
    complemento,
    simple,
    mei,
  ],
) {
  const bool = (x) => x === null ? null : !!x;
  const data_abertura = s &&
    s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6);
  return {
    razao_social,
    porte,
    natureza_juridica,
    data_abertura,
    matriz_filial,
    cnae_principal,
    nome_fantasia,
    cep,
    numero,
    complemento,
    simples: bool(simple),
    mei: bool(mei),
  };
}
const test = process.env.CHECK;
const cases = list.map((file) => {
  const data = readFileSync(file + ".jsonl", "utf8").trim().split("\n").map(
    (x) => JSON.parse(x),
  );
  const rows = prepare(file, data);
  const picks = new Set([
    rows[0],
    rows[Math.floor(rows.length / 2)],
    rows.at(-1),
    rows.find((x) => x.o !== 1) ?? rows[0],
    ...rows.filter((x) => x.r[4] < "19500101"),
  ]);
  const absent = digits(String(file + 4999 * 20000).padStart(8, "0") + "0001");
  assert(!data.some((r) => r[0] === absent));
  return { file, absent, picks: [...picks].map((x) => x.r) };
});
const methods = [];
for (const name of names) {
  const { criarAutocompleteCnpj } = await import(resolve(name + ".mjs"));
  let current, calls = 0;
  const dir = name.replace("-raw", "");
  const payloads = list.map((file) => readFileSync(dir + "/" + file + ".bin"));
  const get = criarAutocompleteCnpj("/test/", async (url, init) => {
    assert.equal(url, "/test/" + list[current] + ".bin");
    assert.equal(init.redirect, "error");
    calls++;
    return new Response(payloads[current]);
  });
  methods.push({
    name,
    t: [],
    async run(i, pass) {
      current = i;
      const { absent, picks } = cases[i];
      if (test) {
        const ids = picks.map((r) => [r[0], expected(r)]);
        ids.push([absent, null]);
        const id = picks[0][0];
        ids.push([id.slice(0, 12), expected(picks[0])], [
          id.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5"),
          expected(picks[0]),
        ]);
        for (const [q, want] of ids) {
          const prev = calls;
          assert.deepEqual(await get(q), want);
          assert.equal(calls, prev + 1);
        }
        const prev = calls;
        assert.equal(await get(id.slice(0, 13) + (9 - id[13])), null);
        assert.equal(calls, prev);
      } else {
        const r = picks[pass % 3], before = performance.now();
        const val = await get(r[0]);
        if (pass >= 0) this.t.push(performance.now() - before);
        assert.deepEqual(val, expected(r));
      }
    },
  });
}
for (let pass = test ? 0 : -1; pass < (test ? 1 : 3); pass++) {
  for (let i = 0; i < (pass < 0 ? 10 : list.length); i++) {
    for (let j = 0; j < methods.length; j++) {
      await methods[(i + j) % methods.length].run(i, pass < 0 ? 0 : pass);
    }
    if (pass < 0) { for (const m of methods) m.t.length = 0; }
    if (i % 50 === 49) console.error(pass, i + 1);
  }
}
for (const { name, t } of methods) {
  t.sort((a, b) => a - b);
  console.log(
    name,
    test ? "ok" : [t.length, t[299].toFixed(3), t[569].toFixed(3)].join(" "),
  );
}
