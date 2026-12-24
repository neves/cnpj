import { loadCatalog } from "./catalog";

const catalog = await loadCatalog(Bun.env.GH_TOKEN);
console.log(`Catálogo gerado com ${catalog.length} releases.`);

const directory = import.meta.dir;
function inlineScript(source: string) {
  return `<script>\n${source.replace(/<\/script/gi, "<\\/script")}\n</script>`;
}

async function buildHtml() {
  const builtAt = new Date();
  const buildTime = builtAt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
  const { outputs } = await Bun.build({
    entrypoints: [`${directory}/app.tsx`],
    target: "browser",
    format: "iife",
    minify: true,
    define: {
      "process.env.NODE_ENV": '"production"',
      EXPLORER_BUILD: JSON.stringify({ iso: builtAt.toISOString(), label: buildTime }),
      EXPLORER_CATALOG: JSON.stringify(catalog),
    },
  });

  const [html, css, sqlite, app] = await Promise.all([
    Bun.file(`${directory}/index.html`).text(),
    Bun.file(`${directory}/styles.css`).text(),
    Bun.file(
      new URL(import.meta.resolve("sql.js/dist/sql-wasm-inline.js")),
    ).text(),
    outputs[0].text(),
  ]);

  return html
    .replace(
      '<link rel="stylesheet" href="./styles.css" />',
      () => `<style>\n${css}\n</style>`,
    )
    .replace(
      '<script type="module" src="./app.tsx"></script>',
      () => `${inlineScript(sqlite)}\n${inlineScript(app)}`,
    );
}

if (Bun.argv.includes("--serve")) {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(Bun.env.PORT ?? 3000),
    development: true,
    routes: {
      "/": {
        GET: async () =>
          new Response(await buildHtml(), {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          }),
      },
    },
  });
  console.log(`Explorador CNPJ em ${server.url}`);
} else {
  const output = `${directory}/dist/index.html`;
  await Bun.write(output, await buildHtml());
  console.log(`HTML gerado em ${output}`);
}
