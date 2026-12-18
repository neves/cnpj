# CNPJ em SQLite

Importe os dados abertos do CNPJ da Receita Federal para SQLite e compare duas competências consecutivas. As bases prontas ficam nos [GitHub Releases](https://github.com/neves/cnpj/releases).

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

> **Dezembro de 2024.** A ausência da partição 3 de estabelecimentos é intencional. O `Estabelecimentos3.zip` disponível contém dados de outubro (`D41012`). Exclua esse arquivo da pasta usada para uma nova carga de dezembro.

## Publicar e arquivar

- `mise run mes:publicar 2025-03` publica a base finalizada na tag `cnpj-2025-03` e verifica os anexos por SHA-256. Inclui o bitmap quando disponível e o diff quando concluído. Use `--preparar` para gerar os anexos localmente. Se a tag já tem um release publicado, a tarefa o reaproveita sem enviar novos anexos.
- `mise run mes:compactar 2025-03` grava uma cópia Zstd em `sqlite/compressed/2025-03/` e **remove a pasta original** após verificar a cópia. Use o comando quando a base já tiver sido usada no diff do mês seguinte.

### Publicar o mês inteiro pelo GitHub Actions

Abra [Publicar todas as tabelas do CNPJ](https://github.com/neves/cnpj/actions/workflows/cnpj-publicar-mes.yml), clique em **Run workflow** e informe `mes` no formato `YYYY-MM`. As dez tabelas rodam em paralelo, cada uma com seu log. O release fica em rascunho até a conferência dos anexos. Se um job falhar, execute novamente para a mesma competência. O workflow reaproveita os anexos válidos do rascunho.

### Publicar uma tabela pelo GitHub Actions

Para iniciar a execução manual, use uma conta com acesso de escrita ao repositório. [Documentação do GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

1. Na aba **Actions**, abra o workflow [Publicar SQLite mensal do CNPJ](https://github.com/neves/cnpj/actions/workflows/cnpj-publicar-tabela.yml).
2. Clique em **Run workflow** e selecione a branch.
3. Preencha **mes** no formato `YYYY-MM` e escolha **tabela**. Por exemplo, use `2025-03` e `empresas`. Clique novamente em **Run workflow** para iniciar.
4. Abra a execução e expanda **Publicar SQLite da tabela** para acompanhar o progresso e ver a duração de cada etapa da publicação, inclusive a importação de cada ZIP.
5. Após o sucesso, abra **Releases** e procure a tag `cnpj-YYYY-MM`. Em **Assets**, baixe o arquivo da tabela. No exemplo, o anexo é `empresas.sqlite.zst` no release `cnpj-2025-03`.

Repita o processo para cada tabela desejada. A execução de `empresas` também publica `cnpj.bitmap.zst` quando as raízes são numéricas. Para complementar um release que já tem o SQLite de empresas, execute `empresas` para a mesma competência.

Para `estabelecimentos`, baixe as duas partes e extraia o SQLite na ordem indicada pelos nomes.

```bash
cat estabelecimentos.sqlite.zst.part1of2 estabelecimentos.sqlite.zst.part2of2 |
  zstd -d -o estabelecimentos.sqlite
```

## Referências

- [Cadastro Nacional da Pessoa Jurídica no Portal Brasileiro de Dados Abertos](https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj)
- [Espelho Casa dos Dados](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/) usado pelo fluxo mensal. Para trocar o espelho, configure `CNPJ_MIRROR_URL`.
- [Layout dos CSVs da Receita Federal](docs/cnpj-metadados.pdf) e [conversões aplicadas na importação](lib/cnpj-layout.ts).
- [Chave de estabelecimentos e impacto no diff](docs/adr/0001-chave-de-estabelecimentos.md).
- [Medições do fluxo mensal](docs/desempenho-2025-02.md) e [benchmark da carga de estabelecimentos](docs/benchmark-estabelecimentos-2025-03.md). Os logs locais registram as durações em `tmp/logs/<run>.jsonl` no campo `elapsedMs`.
