import { resolve } from "node:path";
import { Database } from "bun:sqlite";
import { strict as assert } from "node:assert";
const [dir, sql] = Bun.argv.slice(2);
const { criarAutocompleteCnpj } = await import(resolve("../cnpj-client/dist/index.min.js"));
const inactive = dir.includes("inativos-");
let calls = 0, bytes = 0;
using server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (!/^\/\d{3}\/\d{2}\.bin$/.test(path)) {
      return new Response(null, { status: 404 });
    }
    calls++;
    return new Response(Bun.file(dir + path));
  },
});
const lookup = criarAutocompleteCnpj(
  server.url.href,
  async (u: string, i: RequestInit) => {
    const res = await fetch(u, i);
    assert.equal(res.status, 200);
    assert(!i.headers);
    bytes += Number(res.headers.get("content-length"));
    return res;
  },
);
using db = new Database(sql + "/estabelecimentos.sqlite", { readonly: true });
for (const t of ["empresas", "simples"]) {
  db.run("ATTACH ? AS " + t, [sql + "/" + t + ".sqlite"]);
}
const query = db.query(
  `SELECT razao_social,printf('%02d',porte_empresa) porte,printf('%04d',natureza_juridica) natureza_juridica,data_inicio_atividade d,identificador_matriz_filial m,printf('%07d',cnae_fiscal_principal) cnae_principal,nome_fantasia,cep,numero,complemento,ddd_1,telefone_1,ddd_2,telefone_2,correio_eletronico,opcao_simples s,opcao_mei mei,situacao_cadastral status, motivo_situacao_cadastral motivo, data_situacao_cadastral data_status FROM estabelecimentos JOIN empresas.empresas USING(cnpj_basico) LEFT JOIN simples.simples USING(cnpj_basico) WHERE cnpj_basico=? AND cnpj_ordem=? AND cnpj_dv=?`,
);
let tested = 0, branches = 0, absent = 0;
async function verify(id: string) {
  const r: any = query.get(
    +id.slice(0, 8),
    /^\d+$/.test(id.slice(8, 12)) ? +id.slice(8, 12) : id.slice(8, 12),
    +id.slice(-2),
  );
  assert(r);
  const before = calls;
  const result = await lookup(id);
  assert.equal(calls, before + 1);
  if ((r.status != "02") !== inactive) {
    assert.equal(result, null);
    absent++;
    return;
  }
  if (inactive) {
    assert.equal(result.situacao_cadastral, r.status);
    assert.equal(result.motivo_situacao_cadastral, String(r.motivo).padStart(2, "0"));
    assert.equal(result.data_situacao_cadastral?.replaceAll("-", "") ?? null, r.data_status ? String(r.data_status) : null);
  }
  const d = String(r.d).padStart(8, "0");
  const compact = (s: string | null) =>
    s?.replace(/ +/g, " ").replace(/^ | $/g, "") || null;
  function phone(k: number) {
    const d = String(r["ddd_" + k]), t = String(r["telefone_" + k]);
    return /^[1-9]\d$/.test(d) && /^\d{8}$/.test(t) && Number(t) ? d + t : null;
  }
  const first = phone(1), second = phone(2);
  const mail = (r.correio_eletronico || "").toLowerCase().replace(/ {2,}@/, "@")
    .match(
      /(?<![a-z0-9._%+'-])[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@[ \t]*(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?![a-z0-9-])/,
    );
  const expected = {
    telefone_1: first,
    telefone_2: first === second ? null : second,
    email: mail ? mail[0].replace(/[ \t]/g, "") : null,
    razao_social: compact(r.razao_social) ?? "",
    porte: r.porte,
    natureza_juridica: r.natureza_juridica,
    data_abertura: r.d
      ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6)
      : null,
    matriz_filial: String(r.m),
    cnae_principal: r.cnae_principal,
    nome_fantasia: compact(r.nome_fantasia),
    cep: Number(r.cep) ? String(Number(r.cep)).padStart(8, "0") : null,
    numero: r.numero == null || r.numero === "" ? null : String(r.numero),
    complemento: compact(r.complemento),
    simples: r.s == null ? null : !!r.s,
    mei: r.mei == null ? null : !!r.mei,
  };
  for (const [key, value] of Object.entries(expected)) {
    assert(result?.[key] === value, "Field mismatch: " + key);
  }
  tested++;
  if (r.m == 2) branches++;
}
const sample = db.query(
  `SELECT printf('%08d',cnpj_basico)||CASE WHEN typeof(cnpj_ordem)='integer' THEN printf('%04d',cnpj_ordem) ELSE cnpj_ordem END||printf('%02d',cnpj_dv) id FROM estabelecimentos WHERE cnpj_basico>=? AND cnpj_ordem NOT GLOB '*[^0-9]*' AND situacao_cadastral${inactive ? '!=' : '='}'02' LIMIT 3`,
);
for (let i = 0; i < 200; i++) {
  for (const r of sample.all(i * 320000) as { id: string }[]) {
    await verify(r.id);
  }
}
for (
  const r of db.query(
    `select printf('%08d%04d%02d',cnpj_basico,cnpj_ordem,cnpj_dv) id from estabelecimentos where situacao_cadastral${inactive ? '=' : '!='}'02' and typeof(cnpj_ordem)='integer' limit 100`,
  ).all() as any[]
) await verify(r.id);

for (const id of Bun.argv.slice(4)) await verify(id);
assert.equal(calls, tested + absent);
assert(tested > 0 && absent > 0);
console.log({ calls, bytes, tested, branches, absent });
