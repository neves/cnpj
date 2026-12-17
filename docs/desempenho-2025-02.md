# Medição da carga de fevereiro de 2025

O fluxo usou janeiro de 2025 como única base anterior. A máquina tinha um Core i3-7100, 7,6 GiB de RAM e SSD SATA. Os tempos abaixo são de relógio. O teste de controle ao final separa o efeito da implementação das diferenças entre meses.

## Resultado da carga

| Trecho | Janeiro | Fevereiro |
| --- | ---: | ---: |
| Download e primeira verificação dos ZIPs | 3min33s | 2min19s |
| Importação dos CSVs | 24min53s | 5min56s |
| Transformação, deduplicação e índices SQL | 14min55s | 14min22s |
| Hashes, bitmap e fim da carga | 3min52s | 3min54s |
| Validação da base contra os ZIPs | 2min18s | 1min12s |
| **Do início até a base validada, incluindo interrupções** | **49min31s** | **29min45s** |
| Integridade estrutural, executada à parte | 27min59s | 4min59s |

A preparação caiu cerca de 40% com 0,9% mais registros de entrada. Os tempos de janeiro vieram do log da carga anterior. Havia outras operações de disco em janeiro, inclusive durante o teste de integridade. A variação entre meses não isola o efeito do código.

Em fevereiro, a primeira tentativa encontrou quatro bytes NUL no fim de um campo do registro 448.202 de `Estabelecimentos5.zip`. O leitor passou a remover o preenchimento no final do campo. A linha real produziu o mesmo SHA3 de tabela na versão anterior e na nova. A transação interrompida foi revertida. Os 14 ZIPs confirmados foram reutilizados. A coluna de fevereiro inclui as duas tentativas de importação. O total inclui ainda cerca de 50s de pausa, 1min12s de reverificação dos ZIPs na retomada e o tempo de inicialização dos comandos.

A comparação janeiro → fevereiro com validação do diff acrescentou 8min12s. O fluxo mensal levou **37min57s**. Com a integridade manual em seguida, o total chegou a **42min56s**. Os 37 ZIPs de fevereiro foram preservados.

- O manifesto registrou 193.596.759 linhas e 24.976.697.417 bytes de entrada, com todos os arquivos concluídos. Não houve remoções por duplicidade.
- A validação mensal conferiu esquemas, contagens com índices de hash válidos e 9.389 registros dos CSVs. A verificação estrutural passou nos dez bancos de dados, no manifesto e no diff.
- As dez tabelas do diff foram concluídas. O resumo reconciliou 1.993.812 inclusões e 265.647 exclusões com a diferença entre as bases. Houve 1.743.192 alterações. As quantidades abrangem todas as tabelas, inclusive sócios.

## Onde o tempo foi gasto

| Etapa de fevereiro | Duração | Observação |
| --- | ---: | --- |
| Transformação e índices SQL | 14min22s | Só a construção da tabela final de estabelecimentos levou 10min32s. |
| Comparação e validação do diff | 8min12s | Estabelecimentos consumiu 4min24s, com cerca de 19,7 GB de leituras físicas. |
| Importação dos CSVs | 5min56s | Dois processos por vez, respeitando a ordem dos arquivos de cada tabela. |

Ao construir a tabela final de estabelecimentos, o processo usou 3min21s de CPU, leu 26,6 GB e escreveu 28,3 GB. A diferença entre tempo de relógio e CPU, junto com esse volume de tráfego, aponta para esperas de armazenamento. A próxima experiência recomendada é comparar a ordenação externa com a leitura pelo índice em uma máquina com cache suficiente para a tabela intermediária de 9,8 GiB. Os resultados em amostras pequenas não asseguram ganho com leituras aleatórias no SSD.

A integridade manual usou dois leitores. A verificação de estabelecimentos levou 4min58s e determinou o tempo total. Em paralelo, o Simples levou 10,3s, incluindo 7,0s para copiar o banco de 1,13 GiB para tmpfs. Os demais arquivos foram verificados diretamente na origem.

## Controle com entradas idênticas

A amostra reuniu os primeiros 200 mil registros de cada um de quatro ZIPs de janeiro de 2025, `Empresas3`, `Estabelecimentos3`, `Simples` e `Socios3`. Os três cenários usaram os mesmos arquivos recompactados e destinos novos no mesmo SSD. Cada rodada alternou a ordem. A medição abrangeu `base:importar` do início ao fim, incluindo compilação, transformação, índices e bitmap. A conferência de dados foi cronometrada à parte.

| Configuração | Mediana | Nove medições em segundos, na ordem de execução de cada configuração |
| --- | ---: | --- |
| Versão anterior `5e75eb7` | 7,92 s | 7,92 · 8,28 · 7,37 · 7,53 · 7,53 · 7,95 · 7,44 · 8,03 · 8,29 |
| Leitor nativo com LogTape | 4,68 s | 9,18 · 5,28 · 4,15 · 4,25 · 4,50 · 5,14 · 4,79 · 4,68 · 4,26 |
| Leitor nativo com `CNPJ_LOG=0` | 4,60 s | 4,30 · 4,38 · 4,84 · 4,31 · 4,72 · 4,32 · 4,60 · 5,42 · 4,64 |

A queda da mediana com logs ativos foi de **40,9%** frente à versão anterior. A diferença entre as medianas com e sem logs foi de 84 ms (1,8%), menor que a variação entre rodadas. A primeira medição de 9,18 s ocorreu logo após a verificação de integridade e foi mantida no conjunto. Os quatro hashes SHA3 das tabelas coincidiram entre versões. A validação completa da amostra também conferiu os 800 mil registros com os CSVs.

O microteste com 10 mil pares de início e fim de etapa levou 390,6 ms com LogTape e 4,0 ms sem logs. A diferença equivale a cerca de 39 µs por par, sem contar a inicialização de processos. O arquivo da execução de fevereiro, incluindo a primeira tentativa, a retomada e a integridade manual, contém 501 eventos em 162 KiB.
