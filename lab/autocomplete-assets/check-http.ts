const { criarAutocompleteCnpj } = await import(
  process.env.CNPJ_CLIENT ?? "cnpj-client"
);
import { Database } from "bun:sqlite";
import { strict as assert } from "node:assert";
const [dir, sql] = Bun.argv.slice(2);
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
  `SELECT razao_social,printf('%02d',porte_empresa) porte,printf('%04d',natureza_juridica) natureza_juridica,data_inicio_atividade d,identificador_matriz_filial m,printf('%07d',cnae_fiscal_principal) cnae_principal,nome_fantasia,cep,numero,complemento,opcao_simples s,opcao_mei mei,situacao_cadastral status FROM estabelecimentos JOIN empresas.empresas USING(cnpj_basico) LEFT JOIN simples.simples USING(cnpj_basico) WHERE cnpj_basico=? AND cnpj_ordem=? AND cnpj_dv=?`,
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
  if (r.status != "02") {
    assert.equal(result, null);
    absent++;
    return;
  }
  const d = String(r.d).padStart(8, "0");
  const expected = {
    razao_social: r.razao_social,
    porte: r.porte,
    natureza_juridica: r.natureza_juridica,
    data_abertura: r.d
      ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6)
      : null,
    matriz_filial: String(r.m),
    cnae_principal: r.cnae_principal,
    nome_fantasia: r.nome_fantasia || null,
    cep: r.cep == null || r.cep === "" ? null : String(r.cep),
    numero: r.numero == null || r.numero === "" ? null : String(r.numero),
    complemento: r.complemento || null,
    simples: r.s == null ? null : !!r.s,
    mei: r.mei == null ? null : !!r.mei,
  };
  assert(Bun.deepEquals(result, expected), "field mismatch");
  tested++;
  if (r.m == 2) branches++;
}
const sample = db.query(
  `SELECT printf('%08d',cnpj_basico)||CASE WHEN typeof(cnpj_ordem)='integer' THEN printf('%04d',cnpj_ordem) ELSE cnpj_ordem END||printf('%02d',cnpj_dv) id FROM estabelecimentos WHERE cnpj_basico>=? AND situacao_cadastral='02' LIMIT 3`,
);
for (let i = 0; i < 200; i++) {
  for (const r of sample.all(i * 320000) as { id: string }[]) {
    await verify(r.id);
  }
}
for (
  const r of db.query(
    "select printf('%08d%04d%02d',cnpj_basico,cnpj_ordem,cnpj_dv) id from estabelecimentos where situacao_cadastral!='02' limit 100",
  ).all() as any[]
) await verify(r.id);

for (const id of Bun.argv.slice(4)) await verify(id);
assert.equal(calls, tested + absent);
assert(tested > 0 && absent > 0);
console.log({ calls, bytes, tested, branches, absent });
