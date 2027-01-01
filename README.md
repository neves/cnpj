# CNPJ em SQLite

Baixe as [bases mensais do CNPJ e os comparativos entre meses](https://github.com/neves/cnpj/releases) gerados a partir dos dados abertos da Receita Federal.

## Download dos ZIPs originais do CNPJ

- **Receita Federal (fonte oficial)** — https://arquivos.receitafederal.gov.br/public.php/dav/files/YggdBLfdninEJX9/
- **Casa dos Dados (espelho usado no processamento mensal)** — https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/

Para baixar um arquivo, acrescente ao endereço a pasta da publicação e o nome do ZIP.
A Receita usa `AAAA-MM/Empresas0.zip`. O espelho usa `AAAA-MM-DD/Empresas0.zip`.
O [script mensal](mise-tasks/mes/processar.ts) escolhe a data mais recente disponível no mês.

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

O comando compara o mês informado com o anterior e salva o resultado em `data/sqlite/2025-03/diff.sqlite`. Para manter os ZIPs após a validação, defina `CNPJ_KEEP_ZIPS=1` antes de iniciar.

Consulte o [guia de uso](docs/guia.md) para importar ZIPs locais, consultar históricos e publicar bases.

## Autocomplete de CNPJs com Workers Static Assets

O [cnpj-client](https://github.com/neves/cnpj-client) usa um GET por base consultada e reconstrói localmente os contatos com uma lista fixa de dez domínios de e-mail.

```js
import { criarClienteCnpj } from "https://autocomplete.cnpjs.workers.dev/client.js";
const { buscarCnpj } = criarClienteCnpj();
const dados = await buscarCnpj("00.000.000/0001-91");
```

### Cliente unificado local

O build do projeto vizinho `cnpj-client` oferece validação, autocomplete
e resumo na mesma API. Cada método carrega seu módulo no primeiro
uso. Para testar com o [índice de dezembro](lab/range-cep/PAGINAS.md),
execute na raiz com os projetos lado a lado e os dados locais disponíveis.

```sh
bash lib/autocomplete/prepare.sh
node ../cnpj-client/tools/check-imports.mjs
bun lab/range-cep/check-http.mjs --unified
```

O teste compara os campos comuns das bases C5/C6 e do resumo em arquivo e
por HTTP local. A preparação não publica o índice em R2.

### Gerar, validar e publicar

Use C++20, OpenMP, SQLite com JSON, yyjson, PCRE2 de 8 bits e libdeflate. Os bancos da competência ficam em `data/sqlite/YYYY-MM`. O destino precisa ser novo. Reserve cerca de 16 GB livres e mantenha o projeto cnpj-client ao lado deste repositório.

```sh
(cd ../cnpj-client && bun install --frozen-lockfile && bun run build)
mise run autocomplete:gerar 2026-12
# Ajuste as competências em wrangler.{ativos,inativos,autocomplete}.jsonc.
mise run autocomplete:validar data/sqlite/2026-12
mise run deploy --base ativos
mise run deploy --base inativos
mise run deploy
```

O deploy padrão publica apenas a interface, o cliente e os dicionários. Cada base usa um Worker próprio com 20.000 binários e pode ser publicada separadamente. Acrescente `--dry-run` para simular. Veja os [formatos C5 e C6](docs/autocomplete-format.md). Após o deploy, rode `bun lab/autocomplete-assets/check-cdn.ts`.

### Histórico C5 com 19.900 partes (cliente 0.0.3)

Os 19.900 binários somam 1.144.243.828 bytes para 28.951.681 estabelecimentos ativos. A média foi 56,15 KiB, o p95 foi 57,87 KiB e o máximo foi 60,32 KiB. O módulo minificado ocupa 2.705 bytes ou 1.589 bytes com GZIP. Foram conferidas 701 consultas HTTP contra o SQLite, incluindo uma ordem alfanumérica e 100 inativos.

O cliente C5 requer dados C5. A troca de formato exige atualizar também os clientes que incorporam o decoder.

### Histórico C3 de dezembro de 2026

Os 19.900 binários contêm 28.951.681 registros e somam 783.656.293 bytes. A média foi 38,46 KiB, o p95 foi 39,72 KiB e o máximo foi 41,38 KiB. O módulo minificado ocupa 2.373 bytes.

### Histórico da versão C2 de dezembro de 2026

Os 20.000 arquivos somam 783.680.285 bytes. A média foi 38,27 KiB, o p95 foi 39,51 KiB e o máximo foi 41,09 KiB. Ao migrar, comparamos os códigos numéricos e os demais campos dos 28.951.681 registros com os arquivos C1. O teste HTTP local verificou 600 ativos e 100 inativos contra o SQLite.

### Histórico da versão C1 de dezembro de 2026

A primeira geração C1 reutilizou os registros da exportação de dezembro em 256 arquivos. Os 28.951.681 ativos geraram 746.021.394 bytes (711,46 MiB). A média foi de 36,43 KiB, o p95 de 37,63 KiB e o máximo de 39,23 KiB. O JS minificado com os dicionários ocupou 5.172 bytes ou 2.932 bytes com GZIP.

A validação descomprimiu todos os 20 mil arquivos e conferiu o conteúdo binário de cada um contra o encoder independente do laboratório, usando os mesmos registros de origem. O teste HTTP local comparou 601 ativos, incluindo 23 filiais e uma ordem alfanumérica, e 100 inativos com as bases SQLite. Cada consulta fez um único GET com resposta 200. A medição não inclui latência da CDN.

## Consultar CNPJs offline com Bun

O pacote `cnpj-2026-12.cnpj` contém os quatro índices numéricos de uma competência. Instale uma vez em um diretório novo. Depois, as consultas usam apenas os arquivos locais.

```sh
bun lib/offline/offline.ts instalar data/exports/cnpj-2026-12.cnpj dados/2026-12
bun lib/offline/offline.ts consultar dados/2026-12 00000000000191
bun lib/offline/offline.ts consultar dados/2026-12 000000000002 --ativas
```

O SDK aceita os mesmos formatos e verificadores que o cliente HTTP. Uma resposta negativa em `--ativas` pode indicar ausência ou situação diferente de 02. Consulte primeiro o índice completo se precisar distinguir os dois casos.

```ts
import { criarClienteCnpjLocal } from "./lib/offline/offline";
const todos = criarClienteCnpjLocal("dados/2026-12");
const ativas = criarClienteCnpjLocal("dados/2026-12", true);
await todos.exists("00.000.000/0001-91");
await ativas.exists("000000000002");
```

Para distribuir outra competência, gere os dois pares de arquivos com os comandos da próxima seção e reúna-os na mesma pasta. Se os quatro arquivos já estiverem juntos, execute apenas a segunda linha.

```sh
cp data/exports/ativas-2026-12/{cnpj-ativas.bitmap,filiais-ativas.bin} data/exports/cnpj-2026-12/
bun lib/offline/offline.ts empacotar data/exports/cnpj-2026-12 data/exports/cnpj-2026-12.cnpj
```

O formato `CNPJBR01` guarda quatro fluxos Brotli, na ordem do bitmap completo, máscara de atividade das raízes presentes, sequências de filiais e máscara de atividade das filiais presentes. O cabeçalho tem a assinatura de oito bytes, quatro tamanhos de 32 bits em little-endian e um SHA-256 dos primeiros 24 bytes e dos fluxos. O instalador verifica a integridade antes da extração. Use pacotes de origem confiável. O limite desta versão é de 20 milhões de ordens numéricas acima de 0001. Para atualizar, instale em uma nova pasta e altere o caminho usado pelo cliente.

## Consultar estabelecimentos por HTTP

Gere os dois arquivos a partir da base mensal completa, indicando um novo diretório de saída.

```sh
bun lib/offline/exists-build.ts data/sqlite/2026-12/estabelecimentos.sqlite data/exports/cnpj-2026-12
```

Publique `cnpj.bitmap` e `filiais.bin` juntos na mesma pasta versionada, sem redirecionamento nem compressão HTTP. Use um servidor estático que responda a Range com status 206. Para acesso entre origens, permita a origem via CORS. O cliente valida o intervalo de bytes em Content-Range quando o navegador expõe esse cabeçalho, que pode ficar oculto no GitHub Pages.

```ts
import { criarClienteCnpj } from "./lib/offline/exists";
const cliente = criarClienteCnpj("/cnpj-2026-12/cnpj.bitmap");
await cliente.exists("00.000.000/0001-91");
await cliente.exists("000000000002");
```

Para consultar apenas estabelecimentos ativos, gere o par em outro diretório e use a URL do bitmap de ativos.

```sh
bun lib/offline/exists-build.ts data/sqlite/2026-12/estabelecimentos.sqlite data/exports/ativas-2026-12 --ativas
```

Publique `cnpj-ativas.bitmap` e `filiais-ativas.bin` juntos. Eles podem coexistir com o par completo na mesma pasta. O cliente seleciona automaticamente o arquivo de filiais correspondente. O filtro usa a situação cadastral `02` de cada estabelecimento, independentemente da situação da matriz. Uma resposta negativa pode indicar tanto um cadastro ausente quanto um cadastro sem situação ativa.

```ts
const ativas = criarClienteCnpj("/cnpj-2026-12/cnpj-ativas.bitmap");
await ativas.exists("000000000002");
```

A consulta aceita CNPJ numérico completo com ou sem máscara, 12 dígitos sem verificadores ou a raiz de oito dígitos (com ou sem pontos) como atalho para a ordem 0001. Verificadores incorretos e ordem 0000 retornam false sem acesso à rede. Formatos inválidos e falhas HTTP geram exceção. A presença na competência não comprova situação ativa.

O gerador conta e ignora ordens alfanuméricas (`skipped`). O cliente rejeita essas consultas. O cliente pressupõe uma plataforma little-endian para ler o diretório. A divisão segue a ordem do estabelecimento, independentemente da classificação oficial de matriz ou filial. O bitmap de empresas gerado por `raizes:gerar-bitmap` tem outra finalidade e não deve substituir o de estabelecimentos.

- **0001** — uma requisição de um byte em `cnpj.bitmap`. Para a raiz n, leia o byte na posição inteira de n/8 e teste o bit n % 8, a partir do menos significativo.
- **0002 a 9999** — os cinco primeiros dígitos selecionam dois deslocamentos consecutivos no diretório de `filiais.bin` (100.001 inteiros de 32 bits, little-endian, em bytes desde o início do arquivo). A primeira requisição lê esses oito bytes. Se os deslocamentos forem iguais, a consulta termina. Caso contrário, a segunda lê o intervalo entre eles, excluindo o limite final. Cada registro contém os sete dígitos restantes em três bytes little-endian, em ordem crescente para consulta local.

## Organização do repositório

| Diretório | Conteúdo |
| --- | --- |
| [mise-tasks](mise-tasks/) | Comandos de importação, validação e publicação |
| [lib/core](lib/core/) | Layout das tabelas, bases mensais, hashes e logs |
| [lib/import](lib/import/) | Leitura de ZIPs, carga, transformação e scripts SQL |
| [lib/history](lib/history/) | Comparação entre meses e histórico acumulado |
| [lib/release](lib/release/) | Verificação, compactação e publicação de bases |
| [lib/offline](lib/offline/) | Índices de existência, bitmaps e cliente local |
| [lib/municipios](lib/municipios/) | Mapa de municípios e scripts de atualização |
| [lib/autocomplete](lib/autocomplete/) | Geração dos arquivos, validação e aquecimento do cache |
| [apps/explorer](apps/explorer/) | Aplicação web para consultar as bases |
| [tests](tests/) | Testes automatizados |
| [docs](docs/) | Guias, formatos e benchmarks |
| [docs/reports](docs/reports/) | Resultados de análises e importações anteriores |
| [lab](lab/) | Experimentos e scripts históricos, incluindo conversores CSV, downloads e infraestrutura |

Execute os comandos do projeto na raiz. Os diretórios locais `tmp/`, `data/sqlite/`, `data/diffs/` e `data/exports/` guardam dados de trabalho e resultados gerados.
