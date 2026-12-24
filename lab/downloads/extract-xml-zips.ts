export {}

const xml = await Bun.file(import.meta.dir + "/2026-02.xml").text()
console.log(
  Array.from(xml.match(/\/.+?\.zip/g))
  .map(path => `https://arquivos.receitafederal.gov.br${path}`)
  .join("\n")
)
// bun run extract-xml-zips.ts > links.txt
// wget -i links.txt
