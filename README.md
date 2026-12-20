# CNPJ em SQLite

Importe os dados abertos do CNPJ da Receita Federal para SQLite e compare duas competências consecutivas. As bases prontas ficam nos [GitHub Releases](https://github.com/neves/cnpj/releases).

## Explorar os SQLite das releases

```bash
bun install --frozen-lockfile
bun run explorer
```

O servidor de desenvolvimento abre em [127.0.0.1:3000](http://127.0.0.1:3000/). Atualize a página para carregar mudanças. Use `PORT` para escolher outra porta.

Para publicar, execute `bun run explorer:build` e envie apenas `explorer/dist/index.html`. O navegador consulta as releases públicas do GitHub e lê o SQLite em memória. Se o download automático do anexo for bloqueado por CORS, use **Baixar do GitHub** e depois **Abrir arquivo local** na própria página.

O limite de 50 MB vale também após a descompressão. Para abrir `.sqlite.zst` diretamente, use um navegador com suporte à descompressão Zstandard. Você também pode extrair o `.sqlite` e abri-lo na página.

## Começar

Execute os comandos na raiz do projeto, em um ambiente Linux com Mise, Bash, Bun, `aria2c`, `flock`, `unzip`, `iconv` e `sqlite3` com suporte a `.import --colsep`. Para publicar ou compactar, instale `zstd`. A publicação pelo terminal também exige `gh` autenticado.

```bash
bun install --frozen-lockfile
mise run mes:status 2025-03
mise run mes:processar 2025-03 --sem-publicar
```

Use a competência no formato `YYYY-MM`. `mes:status` consulta o progresso local. `mes:processar` prepara ou reaproveita as bases do mês informado e do anterior, valida a carga e grava o comparativo em `sqlite/YYYY-MM/diff.sqlite`. Repita o mesmo comando para retomar uma execução interrompida.

Depois de validar o comparativo, o fluxo remove os ZIPs usados nas cargas que preparou. Defina `CNPJ_KEEP_ZIPS=1` desde o início para conservá-los. Sem `--sem-publicar`, o fluxo publica a competência no GitHub ao concluir.

Use `mise run ajuda` para consultar o fluxo e `mise tasks` para listar os comandos.

## Importar ZIPs locais

```bash
mise run base:importar tmp/zips/2025-03
mise run base:validar tmp/zips/2025-03
mise run mes:comparar 2025-03
```

A importação transforma os dados e grava cada tabela em seu próprio arquivo em `sqlite/2025-03/`. O manifesto `_cnpj_import.sqlite` registra o inventário e o progresso por ZIP. Mantenha os mesmos arquivos para retomar a carga. Para validar todos os valores, use `mise run base:validar --full tmp/zips/2025-03`. Para verificar a estrutura dos bancos sem os ZIPs, use `mise run base:integridade 2025-03`.

`mes:comparar 2025-03` requer também a base de fevereiro, com o mesmo conjunto de nomes de ZIPs no manifesto. Consulte a visão `resumo` de `diff.sqlite` para ver as contagens por tabela e operação. Nas tabelas do diff, `evento` indica exclusão (0), inclusão (1), versão anterior (2) ou versão nova (3). As versões de uma alteração compartilham o mesmo `mudanca_id` dentro da chave de origem.

Quando a base tem um `cnpj.bitmap`, use `mise run raizes:consultar sqlite/2025-03/cnpj.bitmap 12345678` para verificar a presença de uma raiz numérica.

Em novas cargas de `estabelecimentos`, um CNAE secundário de sete dígitos é armazenado como inteiro. Use `printf('%07d', cnae_fiscal_secundaria)` nos valores inteiros para recuperar o código com zeros à esquerda. Listas continuam como texto. `tipo_logradouro` usa a posição no [dicionário `logradouroTypes`](lib/cnpj-layout.ts) como código inteiro, começando por `0` para `RUA` e `1` para `AVENIDA`. Os valores fora do dicionário preservam a grafia original.

> **Dezembro de 2024.** A ausência da partição 3 de estabelecimentos é intencional. O `Estabelecimentos3.zip` disponível contém dados de outubro (`D41012`). Exclua esse arquivo da pasta usada para uma nova carga de dezembro.

## Publicar e arquivar

- `mise run mes:publicar 2025-03` publica a base finalizada na tag `cnpj-2025-03` e verifica os anexos por SHA-256. Inclui o bitmap quando disponível e o diff quando concluído. Use `--preparar` para gerar os anexos localmente. Se a tag já tem um release publicado, a tarefa o reaproveita sem enviar novos anexos.
- `mise run mes:compactar 2025-03` grava uma cópia Zstd em `sqlite/compressed/2025-03/` e **remove a pasta original** após verificar a cópia. Use o comando quando a base já tiver sido usada no diff do mês seguinte.

## Executar pelo GitHub Actions

Use uma conta com acesso de escrita ao repositório. [Documentação do GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

### Pela interface do GitHub

1. Na aba **Actions**, escolha [Publicar todas as tabelas do CNPJ](https://github.com/neves/cnpj/actions/workflows/cnpj-publicar-mes.yml) para o mês inteiro ou [Publicar SQLite mensal do CNPJ](https://github.com/neves/cnpj/actions/workflows/cnpj-publicar-tabela.yml) para uma tabela.
2. Abra **Run workflow**, selecione a branch `main` e preencha **mes** no formato `YYYY-MM`. Na publicação avulsa, selecione também **tabela**.
3. Clique em **Run workflow** para iniciar. Abra a execução e selecione o job da tabela para acompanhar os logs.

### Pelo terminal

Com o GitHub CLI autenticado, execute um dos comandos na raiz do repositório. Troque `2025-08` pela competência desejada. [Manual do GitHub CLI](https://cli.github.com/manual/gh_workflow_run)

```bash
# Todas as tabelas do mês
gh workflow run cnpj-publicar-mes.yml --ref main -f mes=2025-08

# Só a tabela empresas
gh workflow run cnpj-publicar-tabela.yml --ref main -f mes=2025-08 -f tabela=empresas
```

Use `gh run watch --exit-status` e selecione a execução para acompanhá-la. [Manual de acompanhamento](https://cli.github.com/manual/gh_run_watch)

### Retomar e baixar os arquivos

O workflow mensal roda as dez tabelas em paralelo e publica depois de conferir os anexos. Se falhar, execute novamente o workflow mensal para a mesma competência. Ele reaproveita os anexos válidos do rascunho.

Após a publicação, baixe os arquivos em **Assets** no release `cnpj-YYYY-MM`. A execução de `empresas` também publica `cnpj.bitmap.zst` quando as raízes são numéricas, inclusive para complementar um release publicado que já tem o SQLite de empresas. Para `estabelecimentos`, baixe as duas partes e extraia o SQLite na ordem indicada pelos nomes. [GitHub Releases](https://github.com/neves/cnpj/releases)

A action prepara `estabelecimentos` com `VACUUM INTO` e páginas de 32 KiB, depois compacta com Zstd nível 13.

```bash
cat estabelecimentos.sqlite.zst.part1of2 estabelecimentos.sqlite.zst.part2of2 |
  zstd -d -o estabelecimentos.sqlite
```

### Gerar o diff de todas as tabelas

Em **Actions**, abra [Gerar diff mensal de todas as tabelas](https://github.com/neves/cnpj/actions/workflows/cnpj-diff-mes.yml) e informe a competência atual.

```bash
gh workflow run cnpj-diff-mes.yml --ref main -f mes=2025-05
```

As dez tabelas são comparadas em jobs paralelos com a competência anterior. Cada job publica seu próprio SQLite no release da competência atual. Se um job falhar, os demais continuam.

### Gerar o diff de uma tabela

Em **Actions**, abra [Gerar diff mensal por tabela](https://github.com/neves/cnpj/actions/workflows/cnpj-diff-tabela.yml), clique em **Run workflow** e informe a competência atual (`mes`) e a `tabela`. A action baixa o SQLite da tabela nos releases das duas competências e compara o mês informado com o anterior.

```bash
gh workflow run cnpj-diff-tabela.yml --ref main -f mes=2025-07 -f tabela=empresas
```

Baixe o SQLite em **Assets** no release da competência atual. No exemplo, o arquivo `diff-empresas-2025-06--2025-07.sqlite` fica em `cnpj-2025-07`. O arquivo contém as competências, a tabela com as mudanças e a visão `resumo` com as contagens por operação. A comparação de `estabelecimentos` envolvendo dezembro de 2024 é interrompida por diferença de cobertura da fonte.

O diff é anexado como SQLite e deve ter menos de 2 GiB. Se o release já contiver um diff com o mesmo nome, a action confere o SHA-256 e reaproveita o anexo quando o conteúdo coincide. [Limites dos GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases#storage-and-bandwidth-quotas)

## Referências

- [Cadastro Nacional da Pessoa Jurídica no Portal Brasileiro de Dados Abertos](https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj)
- [Espelho Casa dos Dados](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/) usado pelo fluxo mensal. Para trocar o espelho, configure `CNPJ_MIRROR_URL`.
- [Layout dos CSVs da Receita Federal](docs/cnpj-metadados.pdf) e [conversões aplicadas na importação](lib/cnpj-layout.ts).
- [Chave de estabelecimentos e impacto no diff](docs/adr/0001-chave-de-estabelecimentos.md).
- [Medições do fluxo mensal](docs/desempenho-2025-02.md) e [benchmark da carga de estabelecimentos](docs/benchmark-estabelecimentos-2025-03.md). Os logs locais registram as durações em `tmp/logs/<run>.jsonl` no campo `elapsedMs`.
