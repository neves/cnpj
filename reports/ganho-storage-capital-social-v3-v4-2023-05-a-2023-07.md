# Ganho de armazenamento: capital_social arredondado para INTEGER

Comparação incremental dos snapshots v3 para v4. O tamanho inicial vem do recibo validado salvo imediatamente antes da migração; o tamanho final foi lido após a compactação.

**Total dos três snapshots:** 792.383.488 bytes economizados (1,50% do tamanho inicial agregado).

## 2023-05

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.246.794.240 B | 3.984.302.080 B | +262.492.160 B | +6,18% |
| estabelecimentos.sqlite | 10.020.106.240 B | 10.020.106.240 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 1.567.838.208 B | 1.567.838.208 B | 0 B | 0.00% |
| socios.sqlite | 1.639.710.720 B | 1.639.710.720 B | 0 B | 0.00% |
| **Total 2023-05** | **17.474.764.800 B** | **17.212.272.640 B** | **+262.492.160 B** | **+1,50%** |

## 2023-06

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.271.345.664 B | 4.007.243.776 B | +264.101.888 B | +6,18% |
| estabelecimentos.sqlite | 10.085.044.224 B | 10.085.044.224 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 1.581.645.824 B | 1.581.645.824 B | 0 B | 0.00% |
| socios.sqlite | 1.646.665.728 B | 1.646.665.728 B | 0 B | 0.00% |
| **Total 2023-06** | **17.585.016.832 B** | **17.320.914.944 B** | **+264.101.888 B** | **+1,50%** |

## 2023-07

| Arquivo | Antes | Depois | Ganho / aumento | Variação |
|---|---:|---:|---:|---:|
| _cnpj_import.sqlite | 32.768 B | 32.768 B | 0 B | 0.00% |
| cnaes.sqlite | 102.400 B | 102.400 B | 0 B | 0.00% |
| empresas.sqlite | 4.296.691.712 B | 4.030.902.272 B | +265.789.440 B | +6,19% |
| estabelecimentos.sqlite | 10.153.177.088 B | 10.153.177.088 B | 0 B | 0.00% |
| motivos.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| municipios.sqlite | 131.072 B | 131.072 B | 0 B | 0.00% |
| naturezas.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| paises.sqlite | 16.384 B | 16.384 B | 0 B | 0.00% |
| qualificacoes.sqlite | 8.192 B | 8.192 B | 0 B | 0.00% |
| simples.sqlite | 1.595.256.832 B | 1.595.256.832 B | 0 B | 0.00% |
| socios.sqlite | 1.654.796.288 B | 1.654.796.288 B | 0 B | 0.00% |
| **Total 2023-07** | **17.700.237.312 B** | **17.434.447.872 B** | **+265.789.440 B** | **+1,50%** |

O ganho está em `empresas.sqlite`, que passa a armazenar `capital_social` como inteiro arredondado. Os demais arquivos não tiveram variação líquida nesta etapa.
