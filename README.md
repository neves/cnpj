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

## Autocomplete de CNPJs ativos com Workers Static Assets

O navegador baixa um único arquivo binário com GET, sem Range nem índice externo. O client inclui os dicionários e usa `DecompressionStream("gzip")`. A função retorna os dados de um CNPJ exato com situação cadastral 02 na competência publicada. Um CNPJ ausente ou inativo retorna `null`. Erros de transporte, formato de entrada e leitura geram exceção. Uma consulta de endereço pelo CEP é independente.

```ts
import { criarAutocompleteCnpj } from "./lib/cnpj-autocomplete";

const consultar = criarAutocompleteCnpj("https://autocomplete.cnpjs.workers.dev");
const dados = await consultar("00.000.000/0001-91");
if (dados?.cep) {
  // Consulte o serviço de CEP da aplicação. Preserve dados.numero e dados.complemento.
}
```

A entrada aceita 14 caracteres com ou sem máscara, inclusive ordem alfanumérica com raiz numérica, ou 12 dígitos com cálculo local dos verificadores. A ordem 0000 ou um DV incorreto retorna `null` sem acesso à rede.

O objeto retornado possui apenas estes campos.

| Campo | Representação |
|---|---|
| `razao_social` | Nome empresarial |
| `porte` | Código de dois dígitos |
| `data_abertura` | Início das atividades do estabelecimento em AAAA-MM-DD ou `null` |
| `natureza_juridica` | Código de quatro dígitos |
| `matriz_filial` | Código da Receita, `"1"` para matriz ou `"2"` para filial |
| `cnae_principal` | Código de sete dígitos |
| `nome_fantasia`, `cep`, `numero`, `complemento` | Texto ou `null`, preservando zeros à esquerda |
| `simples`, `mei` | Booleanos ou `null` se a raiz não aparece na tabela Simples |

### Gerar e validar

O gerador requer C++20, OpenMP, SQLite com funções JSON, yyjson e libdeflate. Use as bases `empresas.sqlite`, `estabelecimentos.sqlite` e `simples.sqlite` da mesma competência, reserve cerca de 8 GB livres e escolha um destino novo. Os dados são montados em uma pasta temporária antes da troca de nome. O gerador recusa sobrescrever uma exportação existente.

```sh
src=sqlite/2026-12
dest=exports/autocomplete-assets-2026-12
g++ -O3 -std=c++20 -fopenmp lib/cnpj-autocomplete-build.cpp -lsqlite3 -ldeflate -lyyjson -o /tmp/build-autocomplete
/tmp/build-autocomplete "$src" "$dest"
cp "$dest/cnpj-autocomplete-codes.ts" lib/
bun build --minify --target=browser lib/cnpj-autocomplete.ts --outfile="$dest/cnpj-autocomplete.js"
bun test tests/cnpj-autocomplete.test.ts
bun lab/autocomplete-assets/check-http.ts "$dest/assets" "$src"
```

### Publicação e formato

Publique somente `$dest/assets` como Workers Static Assets, sem script intermediário. Os 20.000 binários ocupam 200 pastas de 100 arquivos, de `000/00.bin` a `199/99.bin`. O arquivo de configuração `_headers` permite GET entre origens e é interpretado pelo Wrangler. O conjunto é público e cada arquivo contém vários estabelecimentos. Sirva os binários sem remover a camada GZIP interna. O cache padrão do navegador revalida a resposta via ETag. Consulte [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) e [Headers](https://developers.cloudflare.com/workers/static-assets/headers/).

Para atualizar o serviço em `autocomplete.cnpjs.workers.dev`, ajuste o diretório em [wrangler.autocomplete.jsonc](wrangler.autocomplete.jsonc) para a competência validada. Com `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` configurados localmente no mise, execute `mise run deploy`. Para validar sem publicar, use `mise run deploy --dry-run`.

Incorpore o módulo JS na aplicação consumidora. Use uma URL de dados versionada por competência junto com o JS gerado para ela. Os dicionários podem mudar entre meses. O cliente rejeita uma assinatura de dicionário incompatível, mas ela não identifica o mês se as tabelas de códigos forem iguais.

Para um CNPJ com raiz numérica e ordem em base 36, o arquivo é `(raiz + 7919 × (ordem − 1)) mod 20000`. O quociente inteiro da raiz por 20.000 identifica uma das 5.000 posições do bitmap de ordem 0001. As demais ordens têm chaves exatas de cinco bytes. O cabeçalho inclui a versão C1, o número do arquivo, a assinatura do dicionário e as contagens. As colunas armazenam diferenças de datas, indicadores, códigos e comprimentos de strings. O client reconstrói o prefixo da razão social quando corresponde à raiz formatada. Veja os [experimentos de compactação](lab/autocomplete-assets/README.md).

### Validação local de dezembro de 2026

A primeira geração C1 reutilizou os registros da exportação de dezembro em 256 arquivos. Os 28.951.681 ativos geraram 746.021.394 bytes (711,46 MiB). A média foi de 36,43 KiB, o p95 de 37,63 KiB e o máximo de 39,23 KiB. O JS minificado com os dicionários ocupou 5.172 bytes ou 2.932 bytes com GZIP.

A validação descomprimiu todos os 20 mil arquivos e conferiu o conteúdo binário de cada um contra o encoder independente do laboratório, usando os mesmos registros de origem. O teste HTTP local comparou 601 ativos, incluindo 23 filiais e uma ordem alfanumérica, e 100 inativos com as bases SQLite. Cada consulta fez um único GET com resposta 200. A medição não inclui latência da CDN.

## Consultar CNPJs offline com Bun

O pacote `cnpj-2026-12.cnpj` contém os quatro índices numéricos de uma competência. Instale uma vez em um diretório novo. Depois, as consultas usam apenas os arquivos locais.

```sh
bun lib/cnpj-offline.ts instalar exports/cnpj-2026-12.cnpj dados/2026-12
bun lib/cnpj-offline.ts consultar dados/2026-12 00000000000191
bun lib/cnpj-offline.ts consultar dados/2026-12 000000000002 --ativas
```

O SDK aceita os mesmos formatos e verificadores que o cliente HTTP. Uma resposta negativa em `--ativas` pode indicar ausência ou situação diferente de 02. Consulte primeiro o índice completo se precisar distinguir os dois casos.

```ts
import { criarClienteCnpjLocal } from "./lib/cnpj-offline";
const todos = criarClienteCnpjLocal("dados/2026-12");
const ativas = criarClienteCnpjLocal("dados/2026-12", true);
await todos.exists("00.000.000/0001-91");
await ativas.exists("000000000002");
```

Para distribuir outra competência, gere os dois pares de arquivos com os comandos da próxima seção e reúna-os na mesma pasta. Se os quatro arquivos já estiverem juntos, execute apenas a segunda linha.

```sh
cp exports/ativas-2026-12/{cnpj-ativas.bitmap,filiais-ativas.bin} exports/cnpj-2026-12/
bun lib/cnpj-offline.ts empacotar exports/cnpj-2026-12 exports/cnpj-2026-12.cnpj
```

O formato `CNPJBR01` guarda quatro fluxos Brotli, na ordem do bitmap completo, máscara de atividade das raízes presentes, sequências de filiais e máscara de atividade das filiais presentes. O cabeçalho tem a assinatura de oito bytes, quatro tamanhos de 32 bits em little-endian e um SHA-256 dos primeiros 24 bytes e dos fluxos. O instalador verifica a integridade antes da extração. Use pacotes de origem confiável. O limite desta versão é de 20 milhões de ordens numéricas acima de 0001. Para atualizar, instale em uma nova pasta e altere o caminho usado pelo cliente.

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

Para consultar apenas estabelecimentos ativos, gere o par em outro diretório e use a URL do bitmap de ativos.

```sh
bun lib/cnpj-exists-build.ts sqlite/2026-12/estabelecimentos.sqlite exports/ativas-2026-12 --ativas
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
