# Crescimento dos pacotes do autocomplete

A competência de dezembro de 2026 é a única com binários C5/C6 medidos
neste levantamento. Ela tem 28.951.681 estabelecimentos ativos em
1.144.508.833 bytes GZIP e 45.840.165 inativos em 1.773.555.127 bytes GZIP.

Para estimar a taxa histórica, usei os diffs completos de dezembro de 2025
a novembro de 2026 em `data/diffs/estabelecimentos_historico.sqlite`.
Inclusões e estados posteriores a alterações contam positivamente.
Exclusões e estados anteriores contam negativamente. Somei os movimentos
por competência e por situação cadastral. A soma das duas bases coincide
com o saldo de estabelecimentos do [relatório mensal de movimentos](../../docs/reports/frequencia-2026-12/movimentos.csv).

Em 12 meses, a média foi de 102.116 ativos e 391.640 inativos adicionais
por competência. A projeção mantém constantes os bytes GZIP por registro e
o crescimento proporcional das partições de cada base. Isso equivale a
cerca de 1,60 MB adicionais de GZIP por pacote médio por mês. No maior
pacote do formato anterior, que recalculava as larguras dos blocos, o
crescimento estimado é de 1,69 MB por mês a partir de 257,34 MB.

| Janela dos diffs | Maior pacote de largura variável passa de 300 MB | Primeiro bloco fixo estimado acima da reserva |
| --- | --- | --- |
| 12 meses | Fevereiro de 2029 | Inativos em setembro de 2028 |
| 6 meses | Janeiro de 2029 | Inativos em março de 2028 |
| 3 meses | Dezembro de 2028 | Ativos em outubro de 2028 |

A tabela é uma projeção por volume de registros. Mudanças de situação
cadastral, preenchimento de campos e composição das partições podem
alterar a taxa de compressão e a data do primeiro estouro.

No formato novo, os 12 pacotes têm comprimento fixo. Os oito maiores têm
298.393.000 bytes e os quatro restantes têm 298.214.000 bytes. O gerador
detecta antes da publicação quando um GZIP ultrapassa 68.996 bytes para
ativos ou 109.996 bytes para inativos. A capacidade do bloco é o primeiro
limite operacional da configuração atual.
