# VACUUM INTO em estabelecimentos de setembro de 2026

Benchmark executado no SSD local em 19 de dezembro de 2026, com SQLite 3.54.1 e Zstd 1.6.0. A base de referência foi reconstruída dos dez ZIPs de setembro de 2026 com staging e inserção ordenada. Ela tem 73.366.147 registros, páginas de 16 KiB e 11.948.064.768 bytes, mesmo tamanho e mesma contagem registrados no job de referência. [Origem dos ZIPs](https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/2026-09-14/) · [Job de referência](https://github.com/neves/cnpj/actions/runs/50415017184/job/155550785791)

Para cada variante, abri o original em modo somente leitura, configurei `PRAGMA page_size` e executei `VACUUM INTO` para outro arquivo. Medi o tamanho físico do SQLite e contei os bytes de `zstd -3 -T2 --check -c` usando o mesmo comando para todas as variantes. Download e reconstrução do original ficaram fora da medição. O limite da bateria foi de 33 min 16 s, a duração total do job de referência. Uma verificação preliminar do original foi interrompida para priorizar a comparação dos tamanhos. O tempo já decorrido continuou contando no limite.

| Variante | SQLite (bytes) | Redução | Zstd 3 (bytes) | Redução | VACUUM (s) | Zstd (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original, 16 KiB | 11.948.064.768 | — | 4.661.954.979 | — | — | 68,976 |
| VACUUM, 4 KiB | 10.732.449.792 | 10,17% | 4.624.751.870 | 0,80% | 160,873 | 69,860 |
| VACUUM, 8 KiB | 10.612.482.048 | 11,18% | 4.605.070.833 | 1,22% | 155,661 | 67,931 |
| VACUUM, 16 KiB | 10.553.835.520 | 11,67% | 4.593.178.780 | 1,48% | 163,591 | 65,331 |
| VACUUM, 32 KiB | 10.524.917.760 | 11,91% | **4.585.737.856** | **1,63%** | 159,718 | 66,189 |
| VACUUM, 64 KiB | **10.510.729.216** | **12,03%** | 4.587.510.925 | 1,60% | 150,523 | 65,557 |

Para reduzir o tamanho baixado, **32 KiB** foi a melhor opção medida com Zstd nível 3. Para reduzir o SQLite extraído, **64 KiB** foi a melhor opção medida. A diferença entre os comprimidos de 32 e 64 KiB foi de 1.773.069 bytes. Manter as páginas de 16 KiB com `VACUUM INTO` já recupera cerca de 90% da economia obtida pela variante de 32 KiB após Zstd.

O menor resultado no nível 3 excedeu em 753.260.332 bytes o limite de 3.832.477.524 bytes para as duas partes da action. A regra atual escolheria nível 9 pelo tamanho dos SQLite reconstruídos. Uma comparação para publicação precisa fixar o nível de Zstd, pois o job de referência usou nível 13 antes do `VACUUM`.

## Validação e encerramento

As cópias de 32 e 64 KiB passaram no `PRAGMA quick_check` e ambas têm 73.366.147 registros. As verificações com contagem levaram 210,217 s e 147,126 s, respectivamente.

A bateria foi interrompida automaticamente no limite de 33 min 16 s. A última leitura de progresso do Zstd nível 13 na cópia de 32 KiB, aos 214 s dessa etapa, registrou cerca de 2,40 GB de entrada lida (23%) e 845 MB de saída parcial. A compressão de nível 13 do original ficou pendente. Assim, a economia pós-compressão e a classificação por tamanho de página foram medidas no nível 3. O tamanho final no nível 13 e o enquadramento no limite da release ficam sem confirmação.

## CNAE secundário e tipo de logradouro codificados

A comparação usa a versão de 32 KiB como referência. Reconstruí todos os 73.366.147 registros em ordem da chave primária, aplicando as expressões do importador aos dois campos, e executei `VACUUM INTO` com páginas de 32 KiB. A reconstrução levou 375 s. Usei o mesmo nível Zstd e as mesmas opções da comparação anterior. O limite de tempo desta bateria também foi de 33 min 16 s.

| Variante de 32 KiB | SQLite (bytes) | Zstd nível 3 (bytes) |
| --- | ---: | ---: |
| Antes das conversões | 10.524.917.760 | 4.585.737.856 |
| CNAE único e tipos de logradouro codificados | 10.183.344.128 | 4.560.629.031 |
| Economia | 341.573.632 (3,25%) | 25.108.825 (0,55%) |

A cópia codificada passou no `PRAGMA quick_check`. Com Zstd nível 13, ela produziu **3.732.759.227 bytes** em 938 s. Uma divisão equilibrada produziria partes de 1.866.379.614 e 1.866.379.613 bytes, ambas abaixo do limite de 1.916.238.762 bytes da action. A maior parte teria 49.859.148 bytes de folga.

O resultado vale para páginas de 32 KiB, `VACUUM INTO` e nível 13 aplicado explicitamente. O benchmark contou os bytes produzidos pelo Zstd em streaming e calculou a divisão em duas partes. A action de publicação continua selecionando o nível pelo tamanho do SQLite que recebe.

A medição da referência de 32 KiB no nível 13 foi interrompida pelo limite de tempo. A última leitura registrou 4,46 GB lidos, cerca de 42% do SQLite. A comparação direta entre as duas variantes está completa no nível 3. No nível 13, o benchmark confirmou o tamanho da variante codificada e o enquadramento no limite de dois anexos.
