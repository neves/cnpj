# Ganho de armazenamento: migração de socios para INTEGER

Comparação incremental dos snapshots v1 para v2. O tamanho inicial vem do recibo validado salvo imediatamente antes da migração; o tamanho final foi lido dos arquivos após a compactação.

**Total dos três snapshots:** 1.329.238.016 bytes economizados (2,28% do tamanho inicial agregado).

## 2023-05

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.246.794.240 B | 4.246.794.240 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.495.918.080 B | 10.495.918.080 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.365.837.312 B | 2.365.837.312 B | 0 B | 0.00% |
| socios.sqlite | 2.173.759.488 B | 1.732.575.232 B | +441.184.256 B | +20,30% |
| **Total 2023-05** | **19.282.624.512 B** | **18.841.440.256 B** | **+441.184.256 B** | **+2,29%** |

## 2023-06

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.271.345.664 B | 4.271.345.664 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.563.661.824 B | 10.563.661.824 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.385.580.032 B | 2.385.580.032 B | 0 B | 0.00% |
| socios.sqlite | 2.182.889.472 B | 1.739.948.032 B | +442.941.440 B | +20,29% |
| **Total 2023-06** | **19.403.792.384 B** | **18.960.850.944 B** | **+442.941.440 B** | **+2,28%** |

## 2023-07

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.296.691.712 B | 4.296.691.712 B | 0 B | 0.00% |
| estabelecimentos.sqlite | 10.634.371.072 B | 10.634.371.072 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 2.405.269.504 B | 2.405.269.504 B | 0 B | 0.00% |
| socios.sqlite | 2.193.608.704 B | 1.748.496.384 B | +445.112.320 B | +20,29% |
| **Total 2023-07** | **19.530.256.384 B** | **19.085.144.064 B** | **+445.112.320 B** | **+2,28%** |

A redução de `socios.sqlite` é o efeito direto principal da conversão dos identificadores. O manifesto `_cnpj_import.sqlite` não teve variação líquida nesta migração.
