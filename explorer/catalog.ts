import { maxSize, type Release } from "./data";

type GitHubRelease = {
  tag_name: string;
  draft: boolean;
  assets: {
    id: number;
    name: string;
    size: number;
    browser_download_url: string;
  }[];
};

export async function loadCatalog(token?: string): Promise<Release[]> {
  const releases: Release[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/repos/neves/cnpj/releases?per_page=100&page=${page}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      throw new Error(
        `O catálogo do GitHub está indisponível (HTTP ${response.status}).`,
      );
    }
    const batch = (await response.json()) as GitHubRelease[];
    for (const release of batch) {
      if (release.draft || !/^cnpj-\d{4}-\d{2}$/.test(release.tag_name))
        continue;
      const assets = release.assets
        .filter(
          ({ name, size }) =>
            /\.sqlite(?:\.zst)?$/i.test(name) && size <= maxSize,
        )
        .map(({ id, name, size, browser_download_url }) => ({
          id,
          name,
          size,
          url: browser_download_url,
        }));
      releases.push({ tag: release.tag_name, assets });
    }
    if (batch.length < 100) break;
  }
  return releases.sort((a, b) => b.tag.localeCompare(a.tag));
}
