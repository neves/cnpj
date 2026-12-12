# Redução de armazenamento de maio a agosto de 2023

Os quatro snapshots e os três diffs passaram de **69,14 GiB para 61,86 GiB**. A redução foi de **7,28 GiB (10,53%)**. Os diffs responderam por 59,02% dos bytes economizados. Entre as tabelas de origem, a maior economia ocorreu em `estabelecimentos`.

## Resultado agregado

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| Snapshots v5 → v6 | 68.528.484.352 | 65.326.469.120 | 3.202.015.232 | 4,67% |
| Diffs JSON → colunas | 5.706.928.128 | 1.095.008.256 | 4.611.919.872 | 80,81% |
| **Total** | 74.235.412.480 | 66.421.477.376 | 7.813.935.104 | 10,53% |

## Snapshots por competência

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| 2023-05 | 16.959.737.856 | 16.167.030.784 | 792.707.072 | 4,67% |
| 2023-06 | 17.067.790.336 | 16.270.237.696 | 797.552.640 | 4,67% |
| 2023-07 | 17.180.143.616 | 16.377.475.072 | 802.668.544 | 4,67% |
| 2023-08 | 17.320.812.544 | 16.511.725.568 | 809.086.976 | 4,67% |

## Diffs por intervalo

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| 2023-05 → 2023-06 | 1.769.930.752 | 337.719.296 | 1.432.211.456 | 80,92% |
| 2023-06 → 2023-07 | 1.753.018.368 | 337.227.776 | 1.415.790.592 | 80,76% |
| 2023-07 → 2023-08 | 2.183.979.008 | 420.061.184 | 1.763.917.824 | 80,77% |

## Origem por arquivo nas quatro competências

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| `_cnpj_import.sqlite` | 147.456 | 147.456 | 0 | 0,00% |
| `cnaes.sqlite` | 409.600 | 409.600 | 0 | 0,00% |
| `empresas.sqlite` | 16.083.341.312 | 16.083.341.312 | 0 | 0,00% |
| `estabelecimentos.sqlite` | 39.480.868.864 | 36.572.905.472 | 2.907.963.392 | 7,37% |
| `motivos.sqlite` | 32.768 | 32.768 | 0 | 0,00% |
| `municipios.sqlite` | 524.288 | 524.288 | 0 | 0,00% |
| `naturezas.sqlite` | 65.536 | 65.536 | 0 | 0,00% |
| `paises.sqlite` | 65.536 | 65.536 | 0 | 0,00% |
| `qualificacoes.sqlite` | 32.768 | 32.768 | 0 | 0,00% |
| `simples.sqlite` | 6.356.762.624 | 6.067.081.216 | 289.681.408 | 4,56% |
| `socios.sqlite` | 6.606.233.600 | 6.601.863.168 | 4.370.432 | 0,07% |

## Espaço em disco

Os arquivos ativos das quatro pastas ocupam 61,91 GiB em disco, incluindo os bitmaps. Os quatro bitmaps mantiveram o tamanho total de 50.000.000 bytes.

A cópia em `sqlite/.before-v6/` ocupa 82,85 GiB, incluindo 13,66 GiB de índices de hash antigos. As pastas ativas de índices ocupam 0,00 GiB na data da medição. Ao comparar competências novas, o processo recria os índices necessários. A redução acima mede os arquivos SQLite de dados e diffs. A cópia de segurança ainda ocupa disco e os caches ficam fora do cálculo da economia.

## Como medimos

Comparamos o tamanho lógico em bytes de cada arquivo original preservado com o do arquivo publicado. Os totais incluem os manifestos, as dez tabelas e os índices internos dos arquivos SQLite. A redução percentual usa a soma dos bytes economizados dividida pela soma dos tamanhos originais. Um GiB corresponde a 1.073.741.824 bytes. Para a ocupação em disco, somamos os blocos alocados aos arquivos.

Os dois importadores passam a definir os tipos dos valores de forma explícita. Os diffs armazenam versões em colunas por categoria. A medição inclui o efeito da reconstrução das árvores do SQLite e da substituição do índice de chaves JSON pelas chaves primárias. Ela não isola o efeito de retirar os tipos declarados.

Conferimos as contagens com os manifestos, executamos `PRAGMA quick_check`, comparamos amostras com as origens e verificamos os totais de cada operação por tabela nos três diffs. Uma alteração ocupa duas linhas e conta uma vez no resumo.

## 2023-05

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| `_cnpj_import.sqlite` | 36.864 | 36.864 | 0 | 0,00% |
| `cnaes.sqlite` | 102.400 | 102.400 | 0 | 0,00% |
| `empresas.sqlite` | 3.984.302.080 | 3.984.302.080 | 0 | 0,00% |
| `estabelecimentos.sqlite` | 9.767.567.360 | 9.047.461.888 | 720.105.472 | 7,37% |
| `motivos.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `municipios.sqlite` | 131.072 | 131.072 | 0 | 0,00% |
| `naturezas.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `paises.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `qualificacoes.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `simples.sqlite` | 1.567.838.208 | 1.496.338.432 | 71.499.776 | 4,56% |
| `socios.sqlite` | 1.639.710.720 | 1.638.608.896 | 1.101.824 | 0,07% |
| **Subtotal do snapshot** | 16.959.737.856 | 16.167.030.784 | 792.707.072 | 4,67% |

## 2023-06

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| `_cnpj_import.sqlite` | 36.864 | 36.864 | 0 | 0,00% |
| `cnaes.sqlite` | 102.400 | 102.400 | 0 | 0,00% |
| `empresas.sqlite` | 4.007.243.776 | 4.007.243.776 | 0 | 0,00% |
| `estabelecimentos.sqlite` | 9.831.915.520 | 9.107.525.632 | 724.389.888 | 7,37% |
| `motivos.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `municipios.sqlite` | 131.072 | 131.072 | 0 | 0,00% |
| `naturezas.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `paises.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `qualificacoes.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `simples.sqlite` | 1.581.645.824 | 1.509.560.320 | 72.085.504 | 4,56% |
| `socios.sqlite` | 1.646.665.728 | 1.645.588.480 | 1.077.248 | 0,07% |
| **Subtotal do snapshot** | 17.067.790.336 | 16.270.237.696 | 797.552.640 | 4,67% |
| `diff.sqlite` | 1.769.930.752 | 337.719.296 | 1.432.211.456 | 80,92% |

## 2023-07

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| `_cnpj_import.sqlite` | 36.864 | 36.864 | 0 | 0,00% |
| `cnaes.sqlite` | 102.400 | 102.400 | 0 | 0,00% |
| `empresas.sqlite` | 4.030.902.272 | 4.030.902.272 | 0 | 0,00% |
| `estabelecimentos.sqlite` | 9.898.868.736 | 9.169.981.440 | 728.887.296 | 7,36% |
| `motivos.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `municipios.sqlite` | 131.072 | 131.072 | 0 | 0,00% |
| `naturezas.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `paises.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `qualificacoes.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `simples.sqlite` | 1.595.256.832 | 1.522.573.312 | 72.683.520 | 4,56% |
| `socios.sqlite` | 1.654.796.288 | 1.653.698.560 | 1.097.728 | 0,07% |
| **Subtotal do snapshot** | 17.180.143.616 | 16.377.475.072 | 802.668.544 | 4,67% |
| `diff.sqlite` | 1.753.018.368 | 337.227.776 | 1.415.790.592 | 80,76% |

## 2023-08

| Arquivo ou grupo | Antes (B) | Depois (B) | Economia (B) | Redução |
|---|---:|---:|---:|---:|
| `_cnpj_import.sqlite` | 36.864 | 36.864 | 0 | 0,00% |
| `cnaes.sqlite` | 102.400 | 102.400 | 0 | 0,00% |
| `empresas.sqlite` | 4.060.893.184 | 4.060.893.184 | 0 | 0,00% |
| `estabelecimentos.sqlite` | 9.982.517.248 | 9.247.936.512 | 734.580.736 | 7,36% |
| `motivos.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `municipios.sqlite` | 131.072 | 131.072 | 0 | 0,00% |
| `naturezas.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `paises.sqlite` | 16.384 | 16.384 | 0 | 0,00% |
| `qualificacoes.sqlite` | 8.192 | 8.192 | 0 | 0,00% |
| `simples.sqlite` | 1.612.021.760 | 1.538.609.152 | 73.412.608 | 4,55% |
| `socios.sqlite` | 1.665.060.864 | 1.663.967.232 | 1.093.632 | 0,07% |
| **Subtotal do snapshot** | 17.320.812.544 | 16.511.725.568 | 809.086.976 | 4,67% |
| `diff.sqlite` | 2.183.979.008 | 420.061.184 | 1.763.917.824 | 80,77% |
