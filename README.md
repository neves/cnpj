# CNPJ em SQLite

Baixe as [bases mensais do CNPJ e os comparativos entre meses](https://github.com/neves/cnpj/releases) gerados a partir dos dados abertos da Receita Federal.

## Explorar as bases

Abra o [explorador online](https://neves.github.io/cnpj/). Para rodar localmente com Bun, execute na raiz do projeto e acesse [127.0.0.1:3000](http://127.0.0.1:3000/).

```bash
bun install --frozen-lockfile
bun run explorer
```

O explorador aceita arquivos SQLite de até 50 MB após a descompressão.

## Processar um mês localmente

Confira os [pré-requisitos](docs/guia.md#começar) e substitua `2025-03` pelo mês desejado.

```bash
mise run mes:processar 2025-03 --sem-publicar
```

O comando compara o mês informado com o anterior e salva o resultado em `sqlite/2025-03/diff.sqlite`. Para manter os ZIPs após a validação, defina `CNPJ_KEEP_ZIPS=1` antes de iniciar.

Consulte o [guia de uso](docs/guia.md) para importar ZIPs locais, consultar históricos e publicar bases.
