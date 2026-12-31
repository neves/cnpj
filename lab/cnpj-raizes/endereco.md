# Consulta completa e endereços em dezembro de 2026

## Consulta com cache aquecido

| Variante | Tamanho com JSON | Média por consulta nas primeiras 2.000 | Média até o limite | Consultas/s até o limite | Consultas nas cinco rodadas |
|---|---:|---:|---:|---:|---:|
| H008 | 702,32 MB | 3,477 µs | 3,785 µs | 264.215 | 52.017 |
| X008 | 951,82 MB | 7,727 µs | 7,781 µs | 128.513 | 25.190 |

Medianas de cinco rodadas por variante no Bun 1.4.5. A mesma sequência de 100 mil chaves existentes (semente 202612) começa pelas 10 mil usadas no aquecimento. O primeiro recorte usa as mesmas duas mil em ambas. A média até o limite cobre quantidades diferentes. O teste confere cada posição e para na primeira verificação após 37,982379 ms. As dez rodadas atingiram o limite. A mais longa levou 43,604 ms, pois a consulta em curso e o agendamento do processo podem atrasar a verificação. Nenhuma posição divergiu. A consulta inclui localização, leitura e construção do objeto. Exclui inicialização, DV, rede e serialização. [Dados brutos](consulta-x008.jsonl).

## Número

O SQLite contém 74.791.845 estabelecimentos com raiz e ordem numéricas. A classificação usa o valor como texto após a importação. Zeros à esquerda perdidos na importação não são recuperáveis. O grupo numérico aceita somente algarismos ASCII, inclusive os 456.385 registros com valor zero.

| Grupo | Registros | Valores distintos |
|---|---:|---:|
| Somente dígitos | 65.818.556 | 50.007 |
| Variações de sem número | 7.023.848 | 481 |
| Letras e dígitos | 1.380.920 | 191.668 |
| Dígitos com espaços ou sinais | 398.217 | 66.383 |
| Outros sem dígitos | 170.304 | 5.846 |

A classificação de sem número é heurística. Remove sinais e espaços, converte para maiúsculas e reconhece as variantes listadas em [endereco.py](endereco.py). Os originais permanecem no CSV. NAOINF aparece 92.013 vezes e fica separado. Não remover caracteres indiscriminadamente de 12A, LOTE 1, 01/02 ou 15-55.

## Complemento

30.642.856 preenchidos e 44.148.989 vazios ou só espaços. Entre os preenchidos há 5.742.664 textos distintos, dos quais 4.818.408 aparecem uma vez. Os percentis 50, 90, 95 e 99 são 8, 31, 37 e 70 caracteres. O máximo é 156. Textos preenchidos somam 397.102.627 bytes em UTF-8, sem delimitadores. Os prefixos abaixo ignoram espaços iniciais. A contagem de valores exatos mantém espaços internos.

| Início | Registros |
|---|---:|
| CASA | 6.301.675 |
| SALA | 3.969.965 |
| APT | 3.357.480 |
| LOJA | 2.595.657 |
| QUADRA | 2.004.742 |
| CONJ | 1.750.443 |
| BLOCO | 929.074 |
| LOTE | 825.478 |

A estimativa para o complemento usa um terminador por registro e alinhamento próprio a cada oito registros, reutilizando os offsets de X008. Huffman por byte acrescentaria 244.763.979 bytes. Separando sequências de dígitos, espaços e demais bytes, as sequências de mais de um byte com pelo menos 100 ocorrências viram símbolos. As demais são codificadas byte a byte. Com 10.313 símbolos adicionais e tabela de 77.987 bytes, o custo calculado é 144.519.599 bytes, total de 1.096.343.829 bytes. São contagens de bits, sem geração ou medição de latência de uma versão com complemento.

## Reprodução

Na raiz, execute os testes sem outra carga concorrente. O extrator requer o SQLite de dezembro e grava as contagens locais. Os CSV contêm textos brutos. Importe a coluna de valores como texto, sem interpretar fórmulas.

```sh
for n in 8 x008; do bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman "$n" 5; done
g++ -O3 -std=c++17 lab/cnpj-raizes/endereco.cpp -lsqlite3 -o tmp/endereco
g++ -O3 -std=c++17 lab/cnpj-raizes/complemento.cpp -o tmp/complemento
tmp/endereco
python3 lab/cnpj-raizes/endereco.py
tmp/complemento
```
