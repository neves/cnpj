# CNPJs

## Por onde começar

Execute os comandos na raiz do projeto. Na primeira execução, instale as dependências com `bun install --frozen-lockfile`. Use o ano e o mês da publicação no formato `YYYY-MM`.

```bash
mise run ajuda                  # Mostra a ordem das tarefas e os pré-requisitos
mise run mes:status 2025-03     # Consulta o que já existe e sugere o próximo passo
mise run mes:processar 2025-03  # Inicia ou retoma o fluxo mensal completo
```

**Para processar um mês, basta executar `mes:processar`.** Se o processo parar, repita o mesmo comando. Depois de validar a comparação, a rotina remove os ZIPs usados nas cargas que preparou e publica o release via `mes:publicar`. Para um fluxo apenas local, passe `--sem-publicar`. Para conservar os arquivos de origem, use `CNPJ_KEEP_ZIPS=1 mise run mes:processar 2025-03` ou a [carga manual](#carga-manual-com-zips-locais).

Use `mise tasks` para listar os comandos e `mise run base:validar --help` para ver um exemplo de ajuda por tarefa. Os nomes antigos continuam disponíveis como aliases de `mise run`. Se um script chama os arquivos diretamente, atualize o caminho para a nova subpasta de `mise-tasks/`.

### Ordem de execução

```text
mes:processar 2025-03
├── Prepara ou reaproveita 2025-02 e depois 2025-03
│   └── Para cada carga nova
│       ├── Baixa os ZIPs e confere os CRCs
│       ├── base:importar
│       │   ├── Importa os CSVs no SQLite
│       │   ├── base:transformar (conversão, deduplicação, hashes e bitmap quando possível)
│       │   └── Cria o índice de sócios
│       └── base:validar (confere a base com os ZIPs)
├── mes:comparar 2025-03 (fevereiro → março)
├── Valida o diff
└── Remove os ZIPs registrados para limpeza
```

O TypeScript decide quais etapas executar com base nos arquivos e nos registros de retomada. Por isso, `mise tasks deps` não mostra as etapas internas. Consulte `mise run ajuda` para ver o fluxo.

### Como interpretar o status

`mes:status` consulta os arquivos locais, os manifestos, os registros em `sqlite/.monthly/` e o progresso por tabela em `diff.sqlite`. Não baixa, cria, corrige ou remove arquivos. A presença dos ZIPs, índices de hash e bitmap não garante sua integridade. A consulta não recalcula hashes nem verifica os CRCs.

Uma comparação pode estar concluída sem ter passado pela validação mensal. A execução manual de `base:validar` também não grava o recibo de `mes:processar`. Se as origens do diff mudarem, preserve o comparativo e o recibo antigos antes de gerar outro.

> **Dezembro de 2024** — A partição 3 de estabelecimentos está ausente por decisão do projeto. O arquivo `Estabelecimentos3.zip` disponível contém dados de outubro (`D41012`). Não o inclua em uma nova carga de dezembro. O status alerta se o manifesto registrar esse arquivo, inclusive quando dezembro for a base anterior. Os importadores leem os ZIPs da pasta informada. Para uma carga manual, use uma pasta com apenas os arquivos válidos. A comparação exige a mesma cobertura de ZIPs nos dois manifestos.

### Carga manual com ZIPs locais

Use esta sequência para importar uma publicação já baixada. O exemplo pressupõe que a base de fevereiro já existe em `sqlite/2025-02/`. Caso contrário, importe e valide fevereiro antes de comparar.

```bash
mise run base:importar tmp/zips/2025-03
mise run base:validar tmp/zips/2025-03
mise run mes:comparar 2025-03
```

A importação inclui a transformação. A validação padrão confere o esquema, as contagens e amostras dos CSVs. Para conferir todos os valores, use `mise run base:validar --full tmp/zips/2025-03`. A comparação isolada grava ou retoma `sqlite/2025-03/diff.sqlite` e preserva os ZIPs.

### Qual tarefa usar

| Tarefa | Quando usar | O que precisa existir |
| --- | --- | --- |
| `ajuda` | Consultar a sequência de comandos | Apenas o projeto |
| `mes:status YYYY-MM` | Consultar o progresso local | Apenas o projeto |
| `mes:processar YYYY-MM` | Processar ou retomar um mês e publicar o release | Acesso ao espelho e, salvo com `--sem-publicar`, `zstd` e `gh` autenticado |
| `mes:comparar YYYY-MM` | Gerar ou retomar só o diff | Bases atual e anterior com os mesmos ZIPs no inventário |
| `mes:publicar YYYY-MM` | Publicar a base como um GitHub Release | Base SQLite finalizada, `zstd` e `gh` autenticado |
| `mes:compactar YYYY-MM` | Arquivar em Zstd e **remover a pasta original** | Base que já não será usada no próximo diff |
| `base:importar ZIPS [DESTINO]` | Importar arquivos locais para SQLite | Pasta com ZIPs da mesma publicação |
| `base:validar ZIPS [DESTINO]` | Conferir a carga com os dados de origem | ZIPs originais e base importada |
| `base:integridade YYYY-MM` | Verificar a estrutura SQLite sem os ZIPs | Manifesto e dez bancos da competência |
| `base:transformar PASTA` | Migrar ou finalizar uma base existente | Pasta SQLite, por exemplo `sqlite/2025-03` |
| `raizes:exportar-txt YYYY-MM` | Exportar raízes para `exports/cnpj-basico-YYYY-MM.txt` | `empresas.sqlite` com raízes numéricas |
| `raizes:gerar-bitmap YYYY-MM` | Recriar o bitmap diretamente da base | `empresas.sqlite` com raízes numéricas |
| `raizes:consultar BITMAP CNPJ` | Consultar uma raiz ou um CNPJ numérico | Arquivo `cnpj.bitmap` |
| `dev:importar-bun ZIPS [DESTINO]` | Testar o importador Bun com unzip | Pasta de ZIPs |
| `dev:importar-bun-nativo ZIPS [DESTINO]` | Testar a leitura nativa de ZIPs em Bun | Pasta de ZIPs |

As tarefas `dev:*` são alternativas a `base:importar`. Use um destino separado para comparar as implementações. A verificação de integridade, a exportação em TXT e a compactação são opcionais.

## Processar um mês completo

```bash
mise run mes:processar 2023-07
```

O fluxo mensal requer Mise, Bash, Bun, aria2c (pacote aria2), flock, unzip, iconv e o CLI sqlite3 com suporte a `.import --colsep`. Para compactar, instale também o Zstandard (`zstd`).

O prefixo `[HH:MM:SS]` em cada linha indica o tempo decorrido desde o início da execução, inclusive durante o download e os subprocessos. Ao retomar, o contador reinicia.

A tarefa localiza a publicação datada de julho no espelho Casa dos Dados, baixa os ZIPs em `tmp/zips/2023-07/`, importa as tabelas em `sqlite/2023-07/`, cria o índice secundário de sócios e as chaves primárias de empresas, estabelecimentos e Simples, gera `sqlite/2023-07/cnpj.bitmap` e grava o diff de junho para julho em `sqlite/2023-07/diff.sqlite`. Se faltar a base de junho, prepara também essa competência como base de comparação. Um espelho alternativo com a mesma estrutura pode ser configurado com `CNPJ_MIRROR_URL`.

Por padrão, o `aria2c` baixa até oito ZIPs em paralelo, com uma conexão por arquivo. Para ajustar o limite, defina `CNPJ_DOWNLOAD_JOBS` com um inteiro positivo.

```bash
CNPJ_DOWNLOAD_JOBS=16 mise run mes:processar 2023-07
```

Dois processos verificam os CRCs em paralelo. A importação só começa depois que todos os ZIPs passam pela verificação. Para retomar, repita o mesmo comando. A tarefa reaproveita os ZIPs válidos e retoma os downloads parciais quando o servidor permite. Mantenha os arquivos `.zip.part` e `.zip.part.aria2` na pasta de download.

A importação salva uma transação por arquivo, os índices são criados individualmente e o diff salva uma transação por tabela em `sqlite/2023-07/diff.sqlite`. Um bloqueio impede duas execuções mensais simultâneas de disputarem os mesmos arquivos.

A validação mensal reaproveita as contagens obtidas durante a criação dos índices de hash, inclusive as ocorrências repetidas de sócios. A opção `--indexed-counts` de `base:validar` exige que a assinatura do índice corresponda ao arquivo atual para usar essa contagem. Sem índice correspondente, na execução manual padrão ou com `--full`, o validador conta as linhas diretamente.

Para verificar a integridade estrutural do manifesto e dos dez bancos de dados de uma competência, execute a tarefa abaixo. Ela abre os arquivos em modo somente leitura e independe dos ZIPs. Como essa verificação é manual, a rotina mensal pode deixar de detectar corrupção estrutural nas bases de origem.

```bash
mise run base:integridade 2023-09
```

A validação de `mes:processar` confere esquemas, contagens e amostras de CSV da carga, executa `PRAGMA quick_check` apenas em `diff.sqlite` e reconcilia inclusões e exclusões do diff com os totais das duas competências. Só então a tarefa remove os ZIPs que preparou e validou. Bases anteriores já completas são reaproveitadas. O diff fica em `sqlite/YYYY-MM/diff.sqlite`; a tabela `diff_progresso` permite retomar sua geração. O histórico de etapas em `sqlite/.monthly/` permite retomar inclusive uma limpeza interrompida, sem repetir o download.

## Publicar uma competência no GitHub

```bash
mise run mes:publicar 2025-02
```

A tarefa publica a tag `cnpj-YYYY-MM` no repositório GitHub do projeto. Ela prepara as dez tabelas SQLite, o bitmap quando disponível e o diff quando concluído para a competência anterior. O manifesto lista o tamanho, a contagem de linhas e a ordem das partes. A publicação começa em rascunho e só é concluída após conferir o tamanho e o SHA-256 de todos os anexos no GitHub. Em caso de falha, execute o comando novamente para reutilizar anexos já conferidos no rascunho. Um release publicado é reaproveitado.

Para preparar os anexos localmente, use `mise run mes:publicar 2025-02 --preparar`. A tarefa imprime a pasta em `tmp/` com os arquivos prontos e preserva os SQLite de origem.

O terminal e o log de desempenho registram o tempo de compactação de cada arquivo e o de upload de cada anexo, inclusive as tentativas que falham. No JSON Lines, consulte `release.compress`, `release.upload` e o campo `elapsedMs`. A medição da compactação cobre o comando Zstd. O tempo de upload cobre o comando `gh release upload` por anexo.

| Tamanho original de `estabelecimentos.sqlite` | Nível Zstd |
| --- | ---: |
| Até 8 GiB | 3 |
| Acima de 8 GiB até 9 GiB | 5 |
| Acima de 9 GiB | 6 |

As demais tabelas usam nível 3. A tarefa calcula a quantidade de partes pelo tamanho **após a compressão**. Cada anexo tem no máximo **1.916.238.762 bytes**, o tamanho aceito para cada parte do release de janeiro de 2025. As partes ficam equilibradas e recebem nomes como `estabelecimentos.sqlite.zst.part1of2` e `estabelecimentos.sqlite.zst.part2of2`.

## Desempenho e diagnóstico

Veja a [medição de fevereiro de 2025](docs/desempenho-2025-02.md) para comparar as etapas, a duração da retomada e o custo dos logs.

Em abril de 2025, o teste de geração do índice de estabelecimentos durante a inserção final reduziu as leituras físicas da etapa de reconstrução e indexação de 30,14 GB para 24,86 GB. O tempo dessa etapa subiu de 10min14s para 11min45s. A execução experimental foi interrompida ao atingir os 23min23s da carga de referência, conforme o limite do benchmark. A geração do índice continua em uma etapa separada.

`base:importar` tenta compilar o leitor nativo com `cc`, SQLite e libzip (incluindo cabeçalhos de desenvolvimento). Ele descompacta o ZIP, converte Latin-1 e grava os valores tipados diretamente no SQLite, sem criar um CSV intermediário ou uma tabela de texto bruto. Cada processo grava uma categoria por vez, na ordem dos arquivos. O leitor descarta bytes NUL de preenchimento no fim dos campos e registra a quantidade em `paddingBytes`. As linhas e o ponto de retomada de cada ZIP são confirmados na mesma transação. O SQLite continua em disco, com sincronização completa. Os novos bancos das quatro maiores categorias usam páginas de 16 KiB.

| Variável | Padrão | Uso |
| --- | --- | --- |
| `CNPJ_NATIVE_IMPORT` | `auto` | Usa o fluxo serial com unzip, iconv e sqlite3 se a compilação falhar. Use `1` para exigir o leitor nativo ou `0` para usar o serial. Uma falha de leitura ou de gravação interrompe a carga. |
| `CNPJ_IMPORT_JOBS` | `2` | Quantidade máxima de categorias simultâneas no leitor nativo, entre 1 e 10. Cada processo usa até cerca de 64 MiB de cache SQLite, além dos buffers de leitura. |
| `CNPJ_CHECK_RAM_MIB` | `0` | Limite por cópia temporária em `/dev/shm` na verificação manual. Use apenas se houver RAM livre suficiente, inclusive dentro de contêineres. |
| `CNPJ_KEEP_ZIPS` | `0` | Com `1`, pula a limpeza e mantém os ZIPs das novas cargas fora da lista de remoção automática. |

`base:integridade` verifica o maior arquivo em paralelo com os demais quando ele tem pelo menos 64 MiB. Cada conexão pede ao SQLite até 2 GiB de mapeamento de memória por arquivo. Esse limite não reserva RAM antecipadamente. Com `CNPJ_CHECK_RAM_MIB=1280`, por exemplo, o segundo leitor pode verificar uma cópia por vez de arquivos entre 64 e 1280 MiB em tmpfs. O original fica sob bloqueio de leitura. Se houver WAL, journal ou espaço insuficiente no tmpfs, a verificação ocorre na origem. A cópia é descartada após o uso.

### Localizar as etapas mais lentas

O LogTape grava JSON Lines em `tmp/logs/<run>.jsonl`. Uma execução mensal e seus subprocessos compartilham o mesmo identificador e arquivo. Para preservar a consulta sem escrita, `mes:status`, `ajuda` e `raizes:consultar` só gravam com `CNPJ_LOG=1` ou `CNPJ_LOG_FILE` explícito. Use `CNPJ_LOG=0` para desativar os logs de desempenho. A saída normal no terminal continua disponível.

```bash
log="$PWD/tmp/logs/carga-$(date +%s).jsonl"
CNPJ_LOG_FILE="$log" mise run mes:processar 2025-02
CNPJ_LOG_FILE="$log" CNPJ_CHECK_RAM_MIB=1280 mise run base:integridade 2025-02

# Exibe os 10 maiores tempos individuais em segundos, agrupando o contexto de cada evento
jq -rs 'map(select(.event == "end" and (.stage | IN("task","command","shell","sqlite.worker") | not)))
  | sort_by(-.elapsedMs) | .[:10][]
  | [.elapsedMs/1000, .task, .stage, .table, .archive, .rowsPerSec] | @tsv' "$log"
```

Cada etapa registra início e fim ou erro. Os campos incluem competência, PID, duração, CPU, pico de memória do processo em KiB, faltas de página que exigiram leitura e operações de disco em bytes. Para subprocessos, consulte também os campos `child*`. Arquivos e tabelas incluem, quando disponíveis, volume, vazão, contagens e reutilização de índices. Não há logs por linha nem valores dos CSVs ou das raízes consultadas. Para identificar uma interrupção, procure eventos `error` e etapas sem fim registrado.

Compare `elapsedMs` de `stage=task` para medir cada comando. As etapas internas e os processos paralelos se sobrepõem, por isso a soma de suas durações pode superar o tempo de parede. Para medir o efeito de uma mudança, use as mesmas entradas, um destino vazio a cada execução e registre se o cache já estava aquecido.

## Importação, transformação e armazenamento

Os importadores Bash e Bun gravam uma pasta por competência. Por exemplo, `mise run base:importar tmp/zips/2023-05` cria `sqlite/2023-05/`. Cada tabela tem seu próprio arquivo, como `empresas.sqlite`, `estabelecimentos.sqlite` e `cnaes.sqlite`. Os índices ficam no arquivo da respectiva tabela. O arquivo `_cnpj_import.sqlite` guarda as contagens, os CRCs e os pontos de retomada dos ZIPs. O segundo argumento do importador permite escolher outra pasta de destino. A primeira transação registra o inventário completo. Para retomar a carga, mantenha os mesmos ZIPs. Se a publicação mudou, use outra pasta de destino.

Na transformação v6, as colunas de dados ficam sem tipo declarado. O layout de `lib/cnpj-layout.ts` define as conversões de cada coluna. O leitor nativo converte inteiros simples durante a leitura e delega as demais regras às mesmas expressões SQL dos outros importadores. Chaves numéricas e datas ficam como inteiros. CNPJs alfanuméricos permanecem como texto, mesmo quando parecem números em notação científica. Em consultas, use parâmetros inteiros para as chaves numéricas, por exemplo `cnpj_basico = 123`. No Simples, `S` vira 1 e `N` vira 0. Outros valores permanecem intactos.

CEP, DDD, telefone, fax, número de endereço, porte, situação cadastral, identificadores de matriz e de sócio e faixa etária passam a inteiros quando a conversão de volta para texto reproduz o original. Assim, `'123'` vira 123 e `'0123'`, `'0000'`, `''` e `'S/N'` continuam como texto. Nomes e descrições sempre preservam o texto.

`capital_social` é arredondado ao inteiro mais próximo; metades são arredondadas para longe de zero. Datas no formato `YYYYMMDD` são armazenadas como o número correspondente; zeros à esquerda podem ser restaurados com preenchimento até oito dígitos. Marcadores `00000000` e `0` ficam como inteiro zero, enquanto campos vazios continuam vazios. A auditoria encontrou um único valor de data com sete dígitos; ele permanece distinguível pelo tamanho do inteiro e não deve ser preenchido como uma data padrão. Em `socios`, os seis dígitos de uma máscara `***dddddd**` são guardados como inteiro de 0 a 999999. Identificadores completos são codificados em faixas maiores para preservar os zeros iniciais e evitar colisões: CPF recebe `10^12 + valor`, CNPJ recebe `10^14 + valor`. Assim, a faixa do inteiro distingue máscara, CPF e CNPJ; a máscara original, porém, não revela qual tipo de documento foi ocultado. Para decodificar um identificador completo, subtraia a faixa e preencha com zeros à esquerda até 11 ou 14 dígitos. Os importadores fazem a conversão inline; a transformação também migra snapshots antigos para o schema atual.

Na transformação v8, a tabela definitiva `empresas` usa `PRIMARY KEY (cnpj_basico)` e `WITHOUT ROWID`. Durante a carga, a tabela de preparação mantém o `rowid` da linha original e um índice temporário por raiz. A importação interrompe a deduplicação se encontrar uma raiz nula ou vazia. Apenas raízes repetidas passam pela classificação. Vence a linha com mais campos preenchidos fora da chave. Em caso de empate, vence o menor `rowid`.

O manifesto registra em `_cnpj_removed` a raiz, as posições originais das linhas removidas e mantidas e suas pontuações. O validador busca a empresa pela raiz normalizada e confere a posição de origem durante a leitura do CSV. A reconstrução elimina o índice secundário e os rowids da tabela definitiva. Consulte o [relatório da migração v8](reports/empresas-v8-2023-05-a-2023-08.md).

Na transformação v5, `estabelecimentos` passa a usar `WITHOUT ROWID` com chave primária `(cnpj_basico, cnpj_ordem, cnpj_dv)`. A importação preserva a ordem original até comparar as 30 colunas das linhas com a mesma chave. Se forem idênticas após a conversão, fica a primeira. A tabela `_cnpj_estabelecimentos_removed` do manifesto registra a chave e os números das linhas removidas e mantidas. Se houver valores divergentes, a transformação interrompe a reconstrução e preserva os registros para análise. O validador busca os estabelecimentos pelo CNPJ completo. A [ADR 0001](docs/adr/0001-chave-de-estabelecimentos.md) explica a escolha da chave e como ela afeta o diff mensal.

Para autorizar a comparação com uma competência anterior, execute `mise run base:transformar DIRETÓRIO` com `CNPJ_ESTABLISHMENT_BASELINE` apontando para o arquivo `estabelecimentos.sqlite` da competência de referência. Para cada CNPJ em conflito, a transformação mantém a única linha que difere da referência quando todas as demais coincidem com ela. A auditoria registra `approved_conflict=1` para cada cópia descartada pela regra.

Com `CNPJ_ESTABLISHMENT_LATEST_STATUS=1`, quando todas as linhas do CNPJ diferem da referência, a transformação mantém a linha com a data de situação cadastral mais recente. A decisão exige datas preenchidas e uma única linha com a maior data. A coluna `resolution` registra qual regra resolveu o conflito.

Com `CNPJ_ESTABLISHMENT_MERGE_TIES=1`, linhas em conflito com a mesma data de situação cadastral podem ser combinadas usando a referência. A transformação mantém as alterações compatíveis de cada linha e interrompe a carga quando duas linhas atribuem valores diferentes ao mesmo campo. O manifesto guarda a referência, as linhas de origem e o resultado em `_cnpj_estabelecimentos_merged`.

`CNPJ_ESTABLISHMENT_ARCHIVE_COPIES` aceita o caminho de um manifesto JSON de descartes aprovados individualmente. Cada entrada traz os rowids e valores das duas linhas, além da posição no ZIP da carga e no lote de referência. A transformação confere o par com a carga em preparação e registra `archived_copy` e `archive_evidence` na auditoria.

Na transformação v7, `simples` usa `PRIMARY KEY (cnpj_basico)` e `WITHOUT ROWID`. O índice secundário anterior fica dispensado. O validador busca cada linha pela raiz normalizada. A chave rejeita valores nulos e repetidos. Uma falha na migração desfaz a reconstrução. Consulte o [relatório de armazenamento e hashes](reports/otimizacoes-v7-2023-05-a-2023-08.md).

Nas novas importações, a transformação grava as tabelas definitivas em `.empresas.final.sqlite` e `.estabelecimentos.final.sqlite`, na pasta da competência. Depois de confirmar a transação com os dados e a auditoria, substitui os arquivos de preparação por renomeação. Isso evita o `VACUUM` nas novas cargas. Alguns arquivos podem ocupar mais espaço porque as páginas ficam parcialmente preenchidas. Migrações de bases antigas ainda podem executar `VACUUM`.

Se houver interrupção, preserve os arquivos ocultos e repita o comando. O manifesto registra a etapa de publicação em `_cnpj_publish` até concluir as duas renomeações. Reserve espaço para os arquivos de preparação, os definitivos e a ordenação temporária.

Defina `SQLITE_TMPDIR` em um disco com espaço disponível. A mudança de arquivos invalida os diffs que usam essa competência. Guarde os diffs antigos e os respectivos arquivos `.monthly/YYYY-MM.diff.json` em outra pasta antes de gerar novos comparativos.

Repetir a transformação preserva os tamanhos originais de referência e mantém o manifesto intacto quando os dados e as métricas permanecem iguais. Para aplicar a transformação a uma pasta já importada, execute o comando abaixo.

```bash
SQLITE_TMPDIR="$PWD/sqlite" mise run base:transformar sqlite/2023-07
```

Para cruzar tabelas da mesma competência, abra `sqlite/2023-05/empresas.sqlite` na raiz do projeto e anexe o outro arquivo à conexão:

```sql
ATTACH DATABASE 'sqlite/2023-05/simples.sqlite' AS regime;
SELECT e.razao_social, s.opcao_mei
FROM main.empresas AS e
JOIN regime.simples AS s USING (cnpj_basico)
WHERE e.cnpj_basico = 0;
```

## Compactar uma competência

```bash
mise run mes:compactar 2023-05
```

O comando **remove a pasta original** `sqlite/2023-05/` após verificar a cópia. Cada arquivo recebe o sufixo `.zst` em `sqlite/compressed/2023-05/`, com a mesma estrutura de subpastas, inclusive `.diff-index/`. O Zstandard usa múltiplas threads e nível 12 por padrão. Para acelerar a compactação, use `CNPJ_ZSTD_LEVEL=9 mise run mes:compactar 2023-05`. O nível aceita inteiros de 1 a 19. Níveis menores priorizam a velocidade e podem gerar arquivos maiores. O terminal mostra o progresso, o tempo decorrido, os tamanhos e a economia percentual por arquivo e no total.

Escolha um mês que já não seja necessário para o próximo diff. Feche os bancos e evite alterações durante a execução. A tarefa compartilha o bloqueio de `mes:processar`, recusa destinos existentes e links simbólicos e compara cada arquivo descompactado byte a byte com o original antes da remoção. Reserve espaço para manter as duas cópias durante a verificação.

## Fazer backup dos arquivos compactados no Google Drive

Na raiz do repositório, com o remoto `gdrive:` configurado no rclone, execute os comandos abaixo. O `rclone move` preserva a estrutura de subpastas no Google Drive e remove cada arquivo local após verificar a cópia por checksum.

```bash
rclone move sqlite/compressed gdrive:bkp/cnpj/sqlite/compressed \
  --checksum --drive-chunk-size 64M \
  --stats 1m --stats-one-line-date --stats-log-level NOTICE &&
rclone rmdirs sqlite/compressed
```

Após o backup, `rclone rmdirs` remove as subpastas vazias e a própria pasta `sqlite/compressed` se estiver vazia. Para manter a pasta principal, use `rclone rmdirs sqlite/compressed --leave-root` no lugar do último comando.

## Diferenças entre competências

Para comparar duas bases importadas, informe somente a competência final. A tarefa deduz o mês anterior e salva o comparativo em `sqlite/2023-06/diff.sqlite`:

```bash
mise run mes:comparar 2023-06
```

Repita o mesmo comando para retomar um diff interrompido. O Bun valida os manifestos e controla uma transação por tabela. O SQLite anexa as origens em modo somente leitura e grava as diferenças diretamente com `INSERT INTO ... SELECT`.

No fim da importação, após a deduplicação e a compactação aplicável, o processo gera um índice SQLite por tabela em `sqlite/YYYY-MM/.diff-index/`. Cada índice guarda as colunas da chave e o XXH3 de 64 bits dos demais valores em `row_hash`. Para sócios, `copies` registra quantas vezes cada combinação de raiz e hash aparece. A mesma leitura das empresas produz o bitmap quando todas as raízes são inteiros no intervalo de 0 a 99.999.999. Uma retomada reutiliza os índices válidos.

O Bun compila a extensão local `lib/cnpj-hash.c` em uma pasta temporária privada. Para o caminho nativo, instale um compilador `cc`, os cabeçalhos de SQLite e a biblioteca de desenvolvimento xxHash. Os campos são codificados na ordem do layout com a marca de tipo do SQLite e o tamanho de cada texto ou BLOB. Isso preserva a distinção entre número, texto, campo vazio e `NULL`, inclusive com quebras de linha dentro de valores. Sem a extensão, ou com `CNPJ_NATIVE_HASH=0`, o Bun calcula XXH3 sobre um array JSON. A assinatura do cache inclui a codificação. Dentro da transação de cada tabela, o diff confere as assinaturas dos dois arquivos anexados. Se outra execução substituiu um deles por uma versão incompatível, a comparação para antes de gravar resultados. Repita o comando para retomar.

O diff usa `EXCEPT` ordenado nos dois sentidos para comparar chaves e hashes. Em `socios`, a comparação inclui também `copies`. Cada chave candidata entra uma única vez na tabela temporária, mesmo quando aparece nos dois sentidos. Só então o diff busca os registros completos nas origens.

Em `empresas` com os dois bitmaps validados, o diff usa uma consulta específica. O XOR dos bitmaps identifica as raízes presentes em apenas um mês. A presença no mês atual indica inclusão e a presença no anterior indica exclusão. Um único `EXCEPT` ordenado do índice anterior contra o atual encontra as alterações, ignorando as exclusões já classificadas. O diff lê cada inclusão apenas no mês atual, cada exclusão apenas no anterior e ambas as versões de cada alteração. A extensão C marca as raízes durante a geração dos hashes, com alternativa em JavaScript. Se o bitmap estiver ausente ou divergente, o processo o reconstrói a partir do índice compacto, confere o SHA-256 e substitui o arquivo atomicamente. Em pastas somente para leitura, o mapa recuperado fica em memória. Quando uma raiz alfanumérica ou fora do intervalo impede a representação, o processo remove o bitmap antigo e usa o diff ordenado nos dois sentidos. O bitmap de empresas não determina a presença de filiais, sócios ou opções do Simples. Para chaves nulas ou repetições inesperadas, o diff volta à comparação exata da tabela.

O [benchmark de julho e agosto de 2023](reports/benchmark-diff-deduplicacao-2023-07-2023-08.md) detalha os tempos de comparação dos índices e de deduplicação das empresas.

Os índices são reutilizados nos meses seguintes. Uma mudança na identificação, tamanho ou data de modificação do arquivo de origem invalida o índice correspondente. É possível remover a pasta `.diff-index` com o processo parado para liberar espaço. A próxima comparação que precisar desses arquivos vai recriá-los. Gerar um índice ausente ou inválido requer uma leitura completa da tabela correspondente. Há um pequeno risco de uma colisão de hash ocultar uma alteração na mesma chave.

A tabela `competencias` guarda os meses comparados. O arquivo `diff.sqlite` contém uma tabela por categoria com as colunas da origem e dois campos extras. A chave da origem junto com `mudanca_id` identifica uma mudança dentro da tabela. O campo `evento` distingue exclusão (0), inclusão (1), versão anterior (2) e versão nova (3). As duas versões de uma alteração têm o mesmo `mudanca_id` e entram uma única vez na visão `resumo`. Consulte as colunas diretamente.

```sql
SELECT * FROM resumo ORDER BY tabela, operacao;

SELECT cnpj_basico, cnpj_ordem, cnpj_dv,
       a.situacao_cadastral AS maio, b.situacao_cadastral AS junho
FROM estabelecimentos AS a
JOIN estabelecimentos AS b
  USING (cnpj_basico, cnpj_ordem, cnpj_dv, mudanca_id)
WHERE a.evento = 2 AND b.evento = 3
  AND a.situacao_cadastral IS NOT b.situacao_cadastral
LIMIT 20;
```

Estabelecimentos são comparados pelo CNPJ completo, empresas e Simples pela raiz, e tabelas de referência pelo código. Linhas idênticas são descontadas com suas repetições. Quando sobram exatamente uma versão antiga e uma nova da mesma chave, o diff registra uma alteração. Para sócios, o pareamento individual é incerto: diferenças são registradas como exclusões e inclusões dentro da mesma raiz.

## Bitmap de raízes de CNPJ

`mise run raizes:gerar-bitmap 2023-06` lê `empresas.cnpj_basico` de `sqlite/2023-06/empresas.sqlite` e gera `sqlite/2023-06/cnpj.bitmap` diretamente, sem precisar do TXT. O arquivo tem 12.500.000 bytes, sem cabeçalho. Para a raiz numérica `n`, consulte a máscara `1 << (n % 8)` no byte `n // 8`.

Para verificar a presença de uma raiz ou CNPJ numérico completo no bitmap:

```bash
mise run raizes:consultar sqlite/2023-06/cnpj.bitmap 12.345.678/0001-90
```

A task aceita a raiz com oito dígitos ou o CNPJ com 14 dígitos, formatado ou sem pontuação. Retorna código 0 quando encontra a raiz, 1 quando não encontra e 2 para entrada inválida ou erro de arquivo.

## Fontes dos dados

- https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj
- https://arquivos.receitafederal.gov.br/index.php/s/YggdBLfdninEJX9
- https://arquivos.receitafederal.gov.br/public.php/dav/files/YggdBLfdninEJX9/cnpj.tar.gz
- [Espelho da Casa dos Dados — maio de 2023](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/2023-05-16/)

```
curl -X PROPFIND https://arquivos.receitafederal.gov.br/public.php/dav/files/YggdBLfdninEJX9/2026-02/ | xmllint --format - > 2026-02.xml
unzip '*.zip' -d csv
```
