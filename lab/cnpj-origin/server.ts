import { Database } from "bun:sqlite";
import { join } from "node:path";
import { logradouroTypes } from "../../lib/core/layout";

const domains = [
  "cnaes",
  "municipios",
  "motivos",
  "paises",
  "naturezas",
  "qualificacoes",
];
const widths: Record<string, number> = {
  natureza_juridica: 4,
  qualificacao_responsavel: 2,
  motivo_situacao_cadastral: 2,
  pais: 3,
  cnae_fiscal_principal: 7,
  cnae_fiscal_secundaria: 7,
  municipio: 4,
  qualificacao_socio: 2,
  qualificacao_representante_legal: 2,
};
type Raw = Record<string, number | string | null>;
type Row = Record<string, string | null>;

// Invert the encodings of the published SQLite snapshot (lib/core/layout.ts).
function decode(raw: Raw): Row;
function decode(raw: Raw | null): Row | null;
function decode(raw: Raw | null): Row | null {
  if (!raw) return null;
  const row: Row = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "cnpj_basico" || key === "cnpj_ordem" || key === "cnpj_dv")
      continue;
    if (typeof value !== "number") row[key] = value;
    else if (key === "tipo_logradouro") row[key] = logradouroTypes[value];
    else if (key === "opcao_simples" || key === "opcao_mei")
      row[key] = "NS"[value];
    else if (key === "cnpj_cpf_socio" || key === "representante_legal") {
      if (value >= 1e14) row[key] = String(value - 1e14).padStart(14, "0");
      else if (value >= 1e12) row[key] = String(value - 1e12).padStart(11, "0");
      else row[key] = "***" + String(value).padStart(6, "0") + "**";
    } else
      row[key] = String(value).padStart(
        key.startsWith("data_") ? 8 : (widths[key] ?? 0),
        "0",
      );
  }
  return row;
}

export function openSnapshot(dir: string) {
  const open = (name: string) =>
    new Database(join(dir, name + ".sqlite"), { readonly: true });
  const catalogs = new Map<string, Map<number, string>>();
  for (const table of domains) {
    using db = open(table);
    const items = db
      .query<{ codigo: number; descricao: string }, []>(
        `SELECT codigo, descricao FROM ${table}`,
      )
      .all();
    catalogs.set(table, new Map(items.map((x) => [x.codigo, x.descricao])));
  }
  const connections: Database[] = [];
  function lookup(table: string, kib: number, extra = "") {
    const db = open(table);
    connections.push(db);
    db.exec(
      `PRAGMA query_only=ON; PRAGMA mmap_size=0; PRAGMA cache_size=-${kib};`,
    );
    return db.query<Raw, (number | string)[]>(
      `SELECT * FROM ${table} WHERE cnpj_basico=?${extra}`,
    );
  }
  const establishments = lookup(
    "estabelecimentos",
    65536,
    " AND cnpj_ordem=? AND cnpj_dv=?",
  );
  const companies = lookup("empresas", 32768);
  const taxes = lookup("simples", 16384);
  const partners = lookup("socios", 32768, " ORDER BY rowid");
  return {
    close() {
      for (const db of connections) db.close();
    },
    find(cnpj: string) {
      if (!valid(cnpj)) return null;
      const root = +cnpj.slice(0, 8);
      const order = cnpj.slice(8, 12);
      const estabelecimento = decode(
        establishments.get(
          root,
          /^\d+$/.test(order) ? +order : order,
          +cnpj.slice(12),
        ),
      );
      if (!estabelecimento) return null;
      const empresa = decode(companies.get(root));
      const simples = decode(taxes.get(root));
      const socios = partners.all(root).map((x) => decode(x));
      const descricoes: Record<string, Record<string, string | null>> = {};
      function label(table: string, code: string | null) {
        if (code)
          (descricoes[table] ??= {})[code] =
            catalogs.get(table)!.get(+code) ?? null;
      }
      label("municipios", estabelecimento.municipio);
      label("paises", estabelecimento.pais);
      label("motivos", estabelecimento.motivo_situacao_cadastral);
      label("cnaes", estabelecimento.cnae_fiscal_principal);
      for (const code of estabelecimento.cnae_fiscal_secundaria?.split(",") ??
        [])
        label("cnaes", code);
      if (empresa) {
        label("naturezas", empresa.natureza_juridica);
        label("qualificacoes", empresa.qualificacao_responsavel);
      }
      for (const partner of socios) {
        label("paises", partner.pais);
        label("qualificacoes", partner.qualificacao_socio);
        label("qualificacoes", partner.qualificacao_representante_legal);
      }
      return { cnpj, estabelecimento, empresa, simples, socios, descricoes };
    },
  };
}

function valid(id: string) {
  if (!/^\d{8}\d{4}\d{2}$/.test(id) || id.slice(8, 12) === "0000")
    return false;
  for (let i = 12; i < 14; i++) {
    let sum = 0;
    for (let j = 0; j < i; j++)
      sum += (id.charCodeAt(j) - 48) * (2 + ((i - j - 1) % 8));
    if (((sum * 10) % 11) % 10 !== +id[i]) return false;
  }
  return true;
}

export function handler<T>(
  month: string,
  find: (id: string) => T | null,
  rate = 50,
  render: (value: T, headers: HeadersInit, req: Request) => Response =
    (value, headers) => Response.json(value, { headers }),
) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error("Use YYYY-MM");
  if (!Number.isSafeInteger(rate) || rate < 1)
    throw Error("Invalid ORIGIN_RPS");
  const prefix = `/v1/${month}/`;
  const headers = {
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  };
  const success = {
    ...headers,
    "Cache-Control": "public, max-age=86400, s-maxage=31536000, immutable",
  };
  // Global token bucket for requests reaching SQLite, independent of forwarded IP headers.
  let tokens = rate,
    last = performance.now();
  return (req: Request) => {
    if (req.method !== "GET" && req.method !== "HEAD")
      return Response.json(
        { error: "method" },
        { status: 405, headers: { ...headers, Allow: "GET, HEAD" } },
      );
    const url = new URL(req.url);
    if (
      url.search ||
      !url.pathname.startsWith(prefix) ||
      !url.pathname.endsWith(".json")
    )
      return Response.json({ error: "route" }, { status: 404, headers });
    const id = url.pathname.slice(prefix.length, -5);
    if (!valid(id))
      return Response.json({ error: "cnpj" }, { status: 400, headers });
    const now = performance.now();
    tokens = Math.min(rate, tokens + ((now - last) * rate) / 1000);
    last = now;
    if (tokens < 1)
      return Response.json(
        { error: "busy" },
        { status: 429, headers: { ...headers, "Retry-After": "1" } },
      );
    tokens--;
    try {
      const record = find(id);
      if (!record)
        return Response.json({ error: "not_found" }, { status: 404, headers });
      return render(record, success, req);
    } catch {
      return Response.json({ error: "unavailable" }, { status: 503, headers });
    }
  };
}

if (import.meta.main) {
  const [dir, month] = Bun.argv.slice(2);
  if (!dir || !month) throw Error("Usage: bun server.ts SNAPSHOT_DIR YYYY-MM");
  const snapshot = openSnapshot(dir);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.PORT ?? 3137),
    maxRequestBodySize: 1024,
    development: false,
    fetch: handler(month, snapshot.find, Number(process.env.ORIGIN_RPS ?? 50)),
  });
  console.log(server.url.href);
}
