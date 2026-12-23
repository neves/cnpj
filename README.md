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

## Consultar estabelecimentos por HTTP

Gere os dois arquivos a partir da base mensal completa, indicando um novo diretório de saída.

```sh
bun lib/cnpj-exists-build.ts sqlite/2026-12/estabelecimentos.sqlite exports/cnpj-2026-12
```

Publique `cnpj.bitmap` e `filiais.bin` juntos na mesma pasta versionada, sem redirecionamento nem compressão HTTP. Use um servidor estático que responda a Range com status 206. Para acesso entre origens, permita a origem via CORS. O cliente valida o intervalo de bytes em Content-Range quando o navegador expõe esse cabeçalho, que pode ficar oculto no GitHub Pages.

```ts
import { criarClienteCnpj } from "./lib/cnpj-exists";
const cliente = criarClienteCnpj("/cnpj-2026-12/cnpj.bitmap");
await cliente.exists("00.000.000/0001-91");
await cliente.exists("000000000002");
```

A consulta aceita CNPJ numérico completo com ou sem máscara, 12 dígitos sem verificadores ou a raiz de oito dígitos (com ou sem pontos) como atalho para a ordem 0001. Verificadores incorretos e ordem 0000 retornam false sem acesso à rede. Formatos inválidos e falhas HTTP geram exceção. A presença na competência não comprova situação ativa.

O gerador conta e ignora ordens alfanuméricas (`skipped`). O cliente rejeita essas consultas. O cliente pressupõe uma plataforma little-endian para ler o diretório. A divisão segue a ordem do estabelecimento, independentemente da classificação oficial de matriz ou filial. O bitmap de empresas gerado por `raizes:gerar-bitmap` tem outra finalidade e não deve substituir o de estabelecimentos.

- **0001** — uma requisição de um byte em `cnpj.bitmap`. Para a raiz n, leia o byte na posição inteira de n/8 e teste o bit n % 8, a partir do menos significativo.
- **0002 a 9999** — os cinco primeiros dígitos selecionam dois deslocamentos consecutivos no diretório de `filiais.bin` (100.001 inteiros de 32 bits, little-endian, em bytes desde o início do arquivo). A primeira requisição lê esses oito bytes. Se os deslocamentos forem iguais, a consulta termina. Caso contrário, a segunda lê o intervalo entre eles, excluindo o limite final. Cada registro contém os sete dígitos restantes em três bytes little-endian, em ordem crescente para consulta local.
