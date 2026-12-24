# Ganho de armazenamento: conversão de datas para INTEGER

Comparação incremental dos snapshots v2 para v3. O tamanho inicial vem do recibo validado salvo imediatamente antes da migração; o tamanho final foi lido após a compactação.

**Total dos três snapshots:** 4.127.416.320 bytes economizados (7,26% do tamanho inicial agregado).

## 2023-05

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.246.794.240 B | 4.246.794.240 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.495.918.080 B | 10.020.106.240 B | +475.811.840 B | +4,53% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.365.837.312 B | 1.567.838.208 B | +797.999.104 B | +33,73% |
| socios.sqlite | 1.732.575.232 B | 1.639.710.720 B | +92.864.512 B | +5,36% |
| **Total 2023-05** | **18.841.440.256 B** | **17.474.764.800 B** | **+1.366.675.456 B** | **+7,25%** |

## 2023-06

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.271.345.664 B | 4.271.345.664 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.563.661.824 B | 10.085.044.224 B | +478.617.600 B | +4,53% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.385.580.032 B | 1.581.645.824 B | +803.934.208 B | +33,70% |
| socios.sqlite | 1.739.948.032 B | 1.646.665.728 B | +93.282.304 B | +5,36% |
| **Total 2023-06** | **18.960.850.944 B** | **17.585.016.832 B** | **+1.375.834.112 B** | **+7,26%** |

## 2023-07

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.296.691.712 B | 4.296.691.712 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.634.371.072 B | 10.153.177.088 B | +481.193.984 B | +4,52% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.405.269.504 B | 1.595.256.832 B | +810.012.672 B | +33,68% |
| socios.sqlite | 1.748.496.384 B | 1.654.796.288 B | +93.700.096 B | +5,36% |
| **Total 2023-07** | **19.085.144.064 B** | **17.700.237.312 B** | **+1.384.906.752 B** | **+7,26%** |

O ganho se concentra em `estabelecimentos.sqlite`, `simples.sqlite` e `socios.sqlite`, cujos campos de data agora usam afinidade INTEGER. Valores vazios permanecem vazios; marcadores zero e o valor numérico fora do padrão foram preservados pelo valor inteiro.
