import { $ } from "bun";
import { appendFile } from "node:fs/promises";

export type Release = {
  tag_name: string;
  draft: boolean;
  body: string;
  assets: { name: string; digest: string; state: string }[];
};

export async function listReleases(): Promise<Release[]> {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error("Repositório ausente");
  const pages =
    await $`gh api --paginate --slurp repos/${repo}/releases?per_page=100`
      .json();
  return pages.flat();
}

export function nextMonth(month: string) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

const mirror = "https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/";
const archives = [
  "Cnaes",
  "Motivos",
  "Municipios",
  "Naturezas",
  "Paises",
  "Qualificacoes",
  "Simples",
  ...["Empresas", "Estabelecimentos", "Socios"].flatMap((name) =>
    Array.from({ length: 10 }, (_, i) => name + i)
  ),
];

async function links(url: string) {
  const html = await $`curl -fsSL --retry 3 --max-time 90 ${url}`.text();
  return Array.from(html.matchAll(/href=["']([^"']+)["']/gi), (m) => m[1]);
}

export async function pending(tags: Set<string>, today: string, read = links) {
  if (Number(today.slice(8)) < 15) return;
  const months = [...tags].filter((tag) =>
    /^cnpj-\d{4}-(0[1-9]|1[0-2])$/.test(tag)
  ).sort();
  if (!months.length) throw new Error("Nenhum release mensal de referência");
  const history = [...tags].filter((tag) =>
    /^cnpj-historico-\d{4}-(0[1-9]|1[0-2])$/.test(tag)
  ).sort().at(-1)?.slice(-7);
  for (
    let month = nextMonth(months[0].slice(-7));
    month <= today.slice(0, 7);
    month = nextMonth(month)
  ) {
    if (tags.has("cnpj-" + month)) {
      // Até dezembro de 2026 os releases eram manuais. O primeiro
      // cumulativo automático incorpora também os diffs antigos pendentes.
      if (month > "2026-12" && (!history || month > history)) {
        return { month, publish: false };
      }
      continue;
    }
    const day = (await read(mirror))
      .filter((s) =>
        /^\d{4}-\d{2}-\d{2}\/$/.test(s) && s.startsWith(month + "-")
      )
      .sort().at(-1);
    if (!day) return;
    const files = new Set(await read(mirror + day));
    const missing = archives.filter((name) => !files.has(name + ".zip"));
    if (missing.length) {
      console.log("ZIPs pendentes:", missing.join(", "));
      return;
    }
    return { month, publish: true };
  }
}

if (import.meta.main) {
  const releases = await listReleases();
  const tags = new Set(releases.filter((r) => !r.draft).map((r) => r.tag_name));
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
  const job = await pending(tags, today);
  console.log(today, job ?? "Nenhuma competência pronta");
  if (job) {
    await appendFile(
      process.env.GITHUB_OUTPUT!,
      `mes=${job.month}\npublicar=${job.publish}\n`,
    );
  }
}
