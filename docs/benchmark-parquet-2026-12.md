# Parquet e SQLite para estabelecimentos de dezembro de 2026

Experimento local em 31/12/2026, Intel Core i3-7100, 7,6 GiB de RAM e SSD SATA. Os [scripts de reprodução](../lab/parquet/README.md) ficam isolados do importador de produção. Os tamanhos usam unidades decimais.

## Base mensal

A tabela SQLite de 10.402.103.296 bytes gerou um Parquet de 3.857.036.087 bytes, redução de 62,9%. Foram mantidas as 30 colunas em 571 grupos de até 131.072 linhas, com Zstd nível 1. A conversão de preparação levou 552,39 s usando DuckDB 2.0.1 com uma thread e a extensão SQLite. Houve outros testes e compilação em paralelo. Esse tempo não representa a importação mensal a partir dos ZIPs.

A origem é a tabela WITHOUT ROWID existente. O filtro aceita apenas raízes e ordens numéricas, com 74.791.845 registros. As duas colunas da chave são INT32. As outras 28 são representações textuais dos valores armazenados, pois o SQLite usa colunas sem tipo declarado e mistura inteiros com textos vazios. Isso não preserva a classe de armazenamento de cada célula. Um substituto definitivo deve especificar o esquema e verificar a equivalência de todas as colunas após aplicar as regras do projeto.

## Uma partição original

Foi baixado somente [Estabelecimentos7.zip](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/2026-12-13/Estabelecimentos7.zip), com 335.913.355 bytes. O membro K3241.K03200Y7.D61212.ESTABELE tinha 1.080.553.373 bytes. A verificação do ZIP passou. O lote teve 4.753.435 registros e nenhuma duplicata detectada pelo importador existente.

O script do projeto terminou em 72,394 s e produziu um estabelecimentos.sqlite de 717.668.352 bytes. Inclui transformação, auditoria, índices e hashes. O tempo de referência anterior para a carga era 847 s em março de 2025. Para os testes subsequentes com o ZIP único, o limite foi o tempo do script desta partição.

Rust com unzip, csv, Arrow e parquet 57.3.3 terminou em 21,03 s internos e 21,25 s de parede, com pico de 1.019.480 KiB no maior processo. O staging levou 9,29 s e a ordenação terminou em 9,62 s acumulados. A saída tem 255.500.727 bytes. O staging em memória guarda os textos Latin-1, ordena um vetor de posições e monta lotes Arrow de 32.768 linhas na ordem final. O resultado é específico desta partição. Para o mês completo, os lotes precisam de limite de memória e intercalação externa.

O DuckDB rejeitou o CSV com o leitor integrado latin-1. Com a extensão encodings e o mapa 8859_1, as duas entradas chegaram à contagem correta no staging. Com uma thread e limite interno de 1.500 MB, unzip pelo pipe levou 28,59 s no staging e a extensão comunitária zipfs levou 26,53 s. Ambos atingiram o limite de 72,394 s na etapa de ordenação e exportação. Havia 72.461.368 bytes parciais no primeiro teste e 0 bytes na saída do segundo. O maior processo atingiu respectivamente 1.832.436 e 2.795.044 KiB. O limite interno do DuckDB não é um teto de RSS.

Esses testes de uma partição dividiram o SSD com a preparação da base mensal. Os protótipos Parquet preservam os textos do CSV, ordenam pela chave e não incluem toda a transformação, auditoria, retomada e geração de hashes da tarefa SQLite. Uma razão entre esses tempos não mede o ganho de uma migração completa.

Em execução isolada com limite de 3.200 MB, DuckDB com unzip terminou em 34,385 s de parede, 32,87 s internos, dos quais 17,90 s no staging. O maior processo atingiu 3.449.876 KiB. O Parquet resultante ocupa 245.164.912 bytes. Mudaram tanto a memória quanto a concorrência no SSD, portanto o ganho não pode ser atribuído inteiramente a um desses fatores.

### Conversão isolada do ZIP, tempo de parede

| Caminho | Tempo | Pico RSS do maior processo | Parquet |
| --- | ---: | ---: | ---: |
| Rust + unzip | 18,501 s | 996 MiB | 255,50 MB |
| DuckDB + unzip | 34,385 s | 3.369 MiB | 245,16 MB |
| DuckDB + zipfs | 37,391 s | 3.596 MiB | 245,16 MB |

Os dois testes isolados do DuckDB usaram 3.200 MB de limite interno. A comparação posicional de cada saída DuckDB com uma saída Rust conferiu os 4.753.435 registros nas 30 colunas sem divergências. O cache do ZIP não foi controlado. Cada caminho teve uma execução isolada, sem contar instalação, compilação ou download.

A escolha para o próximo protótipo é Rust para o importador e leitor, mantendo DuckDB para validação e consultas. A etapa decisiva antes de substituir o SQLite é medir o custo da intercalação mensal com memória limitada, normalização, auditoria e comparação integral com a base histórica.

## Leitura sequencial em Rust

O mesmo executável em modo release leu um arquivo de cada vez, sem concorrência com a preparação do mês. Foi solicitado POSIX_FADV_DONTNEED ao Linux antes de cada leitura. É uma solicitação de descarte de cache, sem garantia de cache frio. Os tempos internos incluem abertura, decodificação, verificação de ordem e checksum. Não incluem escrita do cnpjs.bin nem junções. O SQLite usa rusqlite e converte os inteiros dos campos não chave para a representação textual do Parquet. Arrow lê as colunas projetadas em lotes de 32.768. Os tempos medem esses caminhos de consumo, sem isolar o custo do disco.

Com a projeção das dez colunas de origem do gerador, o Parquet leu 74.791.845 registros em 16,925 s, checksum 66abc4f2fdfff319 e RSS máximo de 27.884 KiB. O SQLite atingiu o limite histórico de 54,53 s com 62 milhões de linhas confirmadas, sem checksum final. A leitura de chaves no Parquet levou 2,277 s e produziu 6acf42b666c2747f. O limite histórico para as chaves era 43,82 s.

A leitura das chaves no SQLite completou em 25,190 s e produziu o mesmo checksum do Parquet, razão de 11,1 vezes. Para comparar as dez colunas com duas execuções completas, foram medidos os primeiros 10.000.000 registros ordenados. SQLite levou 8,863 s e Parquet 2,320 s, razão de 3,82 vezes. Ambos produziram ecea9bb69c7f5505. Esse prefixo não é uma amostra aleatória. Os tempos são observações individuais.

## Referências de implementação

O [leitor CSV do DuckDB](https://duckdb.org/docs/data/csv/overview) aceita esquema explícito. Para ZIP, [zipfs](https://duckdb.org/community_extensions/extensions/zipfs) é uma extensão comunitária. A alternativa com unzip entrega o membro ao DuckDB por um descritor de arquivo. Em Rust, [ByteRecord](https://docs.rs/csv/latest/csv/struct.ByteRecord.html) permite trabalhar com bytes antes da conversão Latin-1. [ArrowWriter](https://docs.rs/parquet/latest/parquet/arrow/arrow_writer/struct.ArrowWriter.html) grava os lotes e [ProjectionMask](https://docs.rs/parquet/latest/parquet/arrow/struct.ProjectionMask.html) seleciona as colunas na leitura.
