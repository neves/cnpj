# Autocomplete C5 e C6

O projeto cnpj produz os dados. [cnpj-client](https://github.com/neves/cnpj-client) mantém o decoder e a demonstração. A distribuição ESM pública fica em `https://autocomplete.cnpjs.workers.dev/client.js`. Os dez domínios fixos de e-mail estão no módulo. O cliente e os binários precisam usar a mesma versão do formato.

## Estrutura

Cada GET retorna um GZIP completo. Para raiz numérica R e ordem composta apenas por dígitos, interprete a ordem como O em base 36 para preservar o endereçamento do formato. Use F = (R + 7919 × (O − 1)) mod 20000 e Q = piso(R / 20000). Escreva F com cinco dígitos e separe os três primeiros como pasta. Os DVs são conferidos antes da busca. Os inteiros abaixo usam little-endian.

| Posição | Conteúdo |
|---|---|
| 0 | ASCII C5 (ativos) ou C6 (não ativos) |
| 2 | F em 2 bytes |
| 4, 6 | Total N e quantidade M com ordem 0001, em 2 bytes cada |
| 8 | Bitmap de 625 bytes, bit Q a partir do menos significativo para ordem 0001 |
| 633 | N − M chaves de 5 bytes, cada uma com Q × 2²¹ + O |
| 633 + 5 × (N − M) | 13 (C5) ou 16 (C6) colunas de N bytes e os textos UTF-8 |

As primeiras M linhas seguem os bits ligados em ordem crescente. As demais seguem as chaves em ordem crescente.

| Coluna | Campo |
|---|---|
| 0–1 | Diferenças de datas módulo 65536 em dias desde 1891-10-23. O valor acumulado 65535 representa nulo. |
| 2 | Bits 0–2 para Simples e MEI, 3–4 para porte, 5 para filial, 6 para o bit superior da natureza e 7 para a raiz omitida da razão social. |
| 3 | Oito bits baixos do prefixo da natureza jurídica. |
| 4–6 | CNAE principal como inteiro de 24 bits, exibido com sete dígitos. |
| 7–10 | Comprimentos em bytes da razão social, fantasia, número e complemento. |
| 11 | Bits 0–5 para comprimento do e-mail armazenado. Bit 6 ligado indica endereço completo. Bit 7 reservado. |
| 12 | Bits 0–4 para domínio. Bits 5, 6 e 7 indicam presença de CEP, telefone 1 e telefone 2. |

No C6, a coluna 13 guarda o índice de base zero na tabela imutável de pares situação/motivo do gerador e do cliente. Novas combinações devem ser acrescentadas no fim nas duas implementações. As colunas 14 e 15 armazenam os dias desde 1891-10-23 em little-endian, sem diferenças, com 65535 para data ausente. O C6 omite CEP inválido e e-mail com 64 bytes ou mais após compactação do domínio.

Simples e MEI, nessa ordem, usam 0 para não/não, 1 para não/sim, 2 para sim/não, 3 para sim/sim e 4 para ambos ausentes. O porte usa os índices de `00, 01, 03, 05`.

A natureza usa os três primeiros dígitos. O prefixo 511 representa 888. Multiplique os dígitos por 4, 3 e 2 respectivamente e some. Se o resto da divisão por 11 for menor que 2, o dígito final é zero. Caso contrário, subtraia o resto de 11.

## Textos e contatos

Os blocos UTF-8 seguem na ordem razão social, fantasia, CEP, número, complemento, e-mail, telefone 1 e telefone 2. Cada bloco contém os valores concatenados na ordem dos registros. Comprimento zero representa ausência nos campos opcionais. O cliente repõe a raiz formatada como `XX.XXX.XXX ` quando indicada. A geração remove espaços excedentes da razão social, fantasia e complemento.

O CEP tem oito dígitos, com zeros à esquerda. CEP ausente ou igual a zero não ocupa espaço no bloco. Cada telefone presente tem dez dígitos (DDD de dois dígitos sem zero inicial e número de oito dígitos diferente de zero). O gerador omite o segundo se for igual ao primeiro e descarta o fax.

O gerador extrai o primeiro e-mail reconhecido e o converte para minúsculas. Os IDs de 0 a 9, em ordem, são imutáveis em C5.

```text
gmail.com | hotmail.com | yahoo.com.br | outlook.com | terra.com.br
uol.com.br | icloud.com | bol.com.br | contabilizei.com.br | maismei.com.br
```

Quando há correspondência, apenas a parte anterior a `@` ocupa o bloco. Os demais endereços ficam completos. Se a parte armazenada ultrapassar 63 bytes, a geração falha para evitar truncamento.

## Atualizações

O Worker autocomplete publica a [demonstração](https://autocomplete.cnpjs.workers.dev/), client.js e os dicionários. Os Workers `ativos.cnpjs.workers.dev` e `inativos.cnpjs.workers.dev` servem 20.000 arquivos cada. Use cnpj-client 0.0.4 ou superior. Clientes anteriores usam outro particionamento e precisam ser atualizados. O primeiro carregamento do módulo é separado da consulta. Um navegador pode revalidar a resposta com ETag, mas uma página aberta conserva o módulo já importado. Cada pedido usa o manifesto de uma versão do Worker. Durante a propagação, consultas consecutivas podem ver meses diferentes. Veja [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).

C5 é incompatível com C3. Valide o módulo junto com os dados antes de publicar. Clientes antigos e páginas já abertas precisam atualizar o módulo para consultar C5.

A geração exporta todos os registros de `cnaes.sqlite` da competência para [cnae.json](https://autocomplete.cnpjs.workers.dev/cnae.json). Cada chave é um código de sete dígitos, incluindo zeros à esquerda, e o valor é a descrição. A demonstração carrega esse dicionário uma vez por página e mantém o código visível se a descrição estiver indisponível.

O arquivo [natureza.json](https://autocomplete.cnpjs.workers.dev/natureza.json) vem de `naturezas.sqlite` da mesma competência. As chaves têm quatro dígitos, incluindo `0000` para natureza não informada. A demonstração usa o campo `natureza_juridica` para consultar a descrição.

## Consulta aos dicionários

O [índice do Worker](https://autocomplete.cnpjs.workers.dev/) permite buscar por código ou descrição. As chaves são strings com zeros à esquerda. Os códigos de municípios seguem a Receita Federal.

- [cnae.json](https://autocomplete.cnpjs.workers.dev/cnae.json) — Atividades econômicas (CNAE), 7 dígitos
- [natureza.json](https://autocomplete.cnpjs.workers.dev/natureza.json) — Naturezas jurídicas, 4 dígitos
- [municipio.json](https://autocomplete.cnpjs.workers.dev/municipio.json) — Municípios da Receita Federal, 4 dígitos
- [pais.json](https://autocomplete.cnpjs.workers.dev/pais.json) — Países, 3 dígitos
- [motivo.json](https://autocomplete.cnpjs.workers.dev/motivo.json) — Motivos da situação cadastral, 2 dígitos
- [qualificacao.json](https://autocomplete.cnpjs.workers.dev/qualificacao.json) — Qualificações dos sócios, 2 dígitos

### Municípios

O valor de cada chave de `municipio.json` passou de texto para um objeto. Para obter o nome, use `municipios["7107"].nome`. A chave continua sendo o código de quatro dígitos da Receita. O campo `ibge` é uma string de sete dígitos. Para `9707` (Exterior), `uf` e `ibge` são nulos.

O mapa local usa a correspondência entre `siafi_id` e `codigo_ibge` de [Municípios Brasileiros](https://github.com/kelvins/municipios-brasileiros) (Kelvin S. do Prado, MIT). Os nomes e as UFs vêm da API de Localidades do IBGE. Quando houver alterações territoriais, atualize o mapa antes de gerar os assets e revise as diferenças.

```sh
curl -fsSL https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv -o tmp/municipios.csv
curl -fsSL https://servicodados.ibge.gov.br/api/v1/localidades/municipios -o tmp/ibge.json
python3 lib/municipios/atualizar.py tmp/municipios.csv tmp/ibge.json
```

## Aquecimento do cache

A geração mensal cria `.warm-pending` fora dos assets. Após o deploy bem-sucedido na mesma máquina, a tarefa de publicação dispara a Action com concorrência 1 e remove o marcador. É necessário ter o GitHub CLI autenticado com permissão de disparar workflows. Um dry run ou uma atualização apenas da página não inicia outro aquecimento.

Para executar manualmente, use a aba Actions ou o comando abaixo. O parâmetro aceita inteiros de 1 a 64 e o padrão é 1.

```sh
gh workflow run autocomplete-cache.yml --repo neves/cnpj -f concurrency=1 -f base=ativos
```

O container já inclui Bun. O script confirma que a Cloudflare identifica a saída como US antes de enviar HEAD para os 20.000 arquivos da base escolhida. Se o runner sair por outro país, o job falha antes do aquecimento. Para testar de outra região, execute localmente `bun lib/autocomplete/warm.ts 1 BR ativos` a partir do Brasil.

Cada tentativa registra o tempo decorrido desde o começo do aquecimento, duração em ms, caminho, tentativa, HTTP, CF-Cache-Status e datacenter do CF-Ray. Falhas de rede, HTTP 408, 429 e 5xx têm até três novas tentativas após 1, 2 e 4 segundos. O resumo usa todas as tentativas, incluindo erros, para a média e os percentis pelo posto mais próximo. O tempo total inclui as esperas. O job falha se algum arquivo continuar indisponível.

Um HIT indica o resultado naquela requisição. Para comparar regiões, consulte arquivos distintos no Brasil antes e depois da passagem do runner, verificando nos logs a ordem dos acessos. Uma consulta HEAD também pode preencher o cache local.
