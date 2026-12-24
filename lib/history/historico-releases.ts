import { $ } from "bun";
const repo = "neves/cnpj";
export const cache = "tmp/historico";

type Asset = { name: string; digest: string };
type Release = { tag_name: string; assets: Asset[]; draft: boolean };
const pages: Release[][] =
  await $`gh api --paginate --slurp repos/neves/cnpj/releases?per_page=100`.json();
export const releases = new Map(
  pages
    .flat()
    .filter((r) => !r.draft && /^cnpj-\d{4}-\d{2}$/.test(r.tag_name))
    .map((r) => [r.tag_name.slice(5), r.assets]),
);
export const months = [...releases.keys()].sort();
if (months.length < 2) throw new Error("Faltam releases para comparar");

export async function download(month: string, name: string) {
  const asset = releases.get(month)?.find((a) => a.name === name);
  if (!asset) throw new Error(`Anexo ausente em ${month}: ${name}`);
  const path =
    cache + "/" + (name.startsWith("diff-") ? name : month + "-" + name);
  async function valid() {
    return (
      (await Bun.file(path).exists()) &&
      "sha256:" + (await $`sha256sum ${path}`.text()).split(" ")[0] ===
        asset!.digest
    );
  }
  if (!(await valid())) {
    await $`gh release download cnpj-${month} -R ${repo} -p ${name} -O ${path} --clobber`;
    if (!(await valid())) throw new Error("SHA-256 divergente: " + path);
  }
  return path;
}
