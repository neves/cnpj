# Importação do CNPJ de setembro de 2023

Execução de 2026-12-12 das 06:46:53 às 08:07:35 (Brasília). **Tempo total de 01:20:42,83**. A base de agosto foi reutilizada. A [publicação de 15 de setembro](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/2023-09-15/) forneceu 37 ZIPs (5,74 GiB) e 20,90 GiB de CSVs descompactados.

Das 172.648.878 linhas lidas, 172.648.871 foram mantidas. A auditoria registrou 6 remoções em empresas e 1 em estabelecimentos.

## Etapas consecutivas

| Etapa | Duração (h:mm:ss,cc) | % do total |
|---|---:|---:|
| Inicialização, agosto e publicação | 00:00:00,38 | 0,01% |
| Download e teste dos ZIPs | 00:03:48,68 | 4,72% |
| Importação dos CSVs | 00:17:22,01 | 21,52% |
| Conversão inicial e deduplicação de empresas | 00:00:44,25 | 0,91% |
| Criação da tabela final de empresas | 00:01:24,95 | 1,75% |
| Auditoria e reconstrução de estabelecimentos | 00:11:55,13 | 14,77% |
| Índice de sócios e conclusão da transação | 00:00:23,29 | 0,48% |
| Compactação | 00:11:58,02 | 14,83% |
| Registro dos tamanhos | 00:00:00,11 | 0,00% |
| Hashes, bitmap e finalização da importação | 00:04:15,26 | 5,27% |
| Validação da carga e amostras de CSV | 00:02:34,92 | 3,20% |
| Verificação SQLite e recibo da base | 00:16:48,38 | 20,82% |
| Diff entre agosto e setembro | 00:09:11,74 | 11,39% |
| Validação e recibo do diff | 00:00:15,58 | 0,32% |
| Limpeza e encerramento | 00:00:00,13 | 0,00% |

A medição usa o tempo decorrido entre mensagens de início de cada etapa numa cópia temporária instrumentada da tarefa mensal. O relógio monotônico inclui esperas de disco e rede. As tabelas seguintes detalham intervalos já incluídos nos tempos acima.

A compactação levou 3 min 04,70 s em empresas e 8 min 53,32 s em estabelecimentos. A operação individual mais demorada foi auditar e reconstruir estabelecimentos, com 11 min 55,13 s.

## Carga por categoria

| Tabela | ZIPs | Download e teste | Carga | Linhas de origem | Linhas finais |
|---|---:|---:|---:|---:|---:|
| cnaes | 1 | 00:00:00,23 | 00:00:00,06 | 1.359 | 1.359 |
| empresas | 10 | 00:00:47,37 | 00:03:47,58 | 54.982.280 | 54.982.274 |
| estabelecimentos | 10 | 00:02:18,16 | 00:09:25,22 | 57.873.637 | 57.873.636 |
| motivos | 1 | 00:00:00,19 | 00:00:00,06 | 61 | 61 |
| municipios | 1 | 00:00:00,21 | 00:00:00,06 | 5.571 | 5.571 |
| naturezas | 1 | 00:00:00,20 | 00:00:00,06 | 90 | 90 |
| paises | 1 | 00:00:00,31 | 00:00:00,05 | 255 | 255 |
| qualificacoes | 1 | 00:00:00,21 | 00:00:00,05 | 68 | 68 |
| simples | 1 | 00:00:16,45 | 00:02:09,62 | 36.566.479 | 36.566.479 |
| socios | 10 | 00:00:25,36 | 00:01:57,85 | 23.219.078 | 23.219.078 |

A carga por categoria exclui a preparação do inventário e a abertura da transformação.

## Índices, validação e diff

| Tabela | Hashes | quick_check | Comparação | Inclusões | Exclusões | Alterações |
|---|---:|---:|---:|---:|---:|---:|
| cnaes | 00:00:00,03 | 00:00:00,00 | 00:00:00,01 | 0 | 0 | 0 |
| empresas | 00:00:40,85 | 00:03:24,56 | 00:01:35,48 | 297.189 | 0 | 163.726 |
| estabelecimentos | 00:01:30,36 | 00:09:56,75 | 00:04:32,58 | 306.843 | 0 | 440.678 |
| motivos | 00:00:00,03 | 00:00:00,04 | 00:00:00,01 | 0 | 0 | 0 |
| municipios | 00:00:00,04 | 00:00:00,02 | 00:00:00,02 | 0 | 0 | 0 |
| naturezas | 00:00:00,03 | 00:00:00,00 | 00:00:00,01 | 0 | 0 | 0 |
| paises | 00:00:00,03 | 00:00:00,00 | 00:00:00,01 | 0 | 0 | 0 |
| qualificacoes | 00:00:00,03 | 00:00:00,00 | 00:00:00,02 | 0 | 0 | 0 |
| simples | 00:00:39,31 | 00:01:19,32 | 00:00:45,45 | 288.436 | 28 | 164.088 |
| socios | 00:01:23,93 | 00:02:07,69 | 00:02:17,10 | 342.640 | 240.985 | 0 |

O diff contém 1.235.108 inclusões, 241.013 exclusões e 768.492 alterações. Cada alteração guarda as duas versões. A comparação por tabela exclui a preparação dos índices. O último intervalo de verificação inclui a gravação do recibo.

A rotina conferiu 9.388 linhas dos CSVs por amostragem, contagens, auditorias, integridade SQLite e reconciliação do diff nas dez tabelas. Os ZIPs foram removidos após a validação.

## Armazenamento final

| Arquivos | Tamanho lógico |
|---|---:|
| Tabelas e manifesto | 13,28 GiB |
| Índices de hash e bitmap | 3,48 GiB |
| Diff | 0,30 GiB |
| Total | 17,06 GiB |

O [registro de execução](importacao-2023-09.log) contém horários, segundos acumulados e mensagens de cada etapa.
