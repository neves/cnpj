# Reconstrução de empresas e estabelecimentos sem VACUUM

Amostra local de setembro de 2023, executada no SSD em 12 de dezembro de 2026. Para cada execução, copiamos as primeiras 500.000 linhas de cada tabela para bancos de preparação novos, sem as chaves primárias finais. Os dados de origem já estavam ordenados e deduplicados. As demais tabelas estavam vazias.

Medimos da abertura da transformação até o fechamento dos arquivos finais, incluindo a compactação no caminho antigo. Ficaram fora da medição a cópia da amostra, o download, a carga dos CSVs, a geração de hashes e o diff.

| Método | Tempos (s) | Mediana (s) | Empresas (bytes) | Estabelecimentos (bytes) |
| --- | --- | ---: | ---: | ---: |
| Reconstrução no mesmo arquivo e VACUUM | 3,945 / 9,232 / 11,873 | 9,232 | 24.858.624 | 58.449.920 |
| Arquivos separados e renomeação | 2,233 / 3,236 / 4,614 | 3,236 | 28.053.504 | 64.802.816 |

Na amostra, a mediana caiu 65% e os dois arquivos juntos cresceram 11,5%. Houve atividade concorrente no SSD e variação nos tempos. O ganho no mês completo ainda precisa ser medido.

Os doze arquivos passaram em `PRAGMA quick_check`, com 500.000 linhas cada e `freelist_count=0`. Para cada tabela, o SHA3-256 da consulta ordenada pela chave primária, incluindo todos os valores e seus tipos SQLite, coincidiu nas seis execuções. Os testes automatizados cobrem duplicatas, conflitos e retomada entre as renomeações.
