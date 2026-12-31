# Número e complemento no X008 de dezembro de 2026

Simulação sobre os 74.791.845 estabelecimentos. O arquivo de referência, com o JSON externo, tem 951.824.230 bytes e já inclui o número. A entrada de complemento é produzida pelo [extrator](endereco.cpp) na mesma ordem de raiz e ordem numéricas. O estudo mantém o índice e a ordem dos registros. Os tamanhos são contagens de bits Huffman com tabelas e arredondamento por bloco. Não há novo arquivo de distribuição nem medição de latência.

## Normalização

O teste remove espaços ASCII externos e reduz sequências de espaços internos a um único espaço nos dois campos. Apenas no número, usa a classificação de [sem número](endereco.py) para substituir variantes por S/N. Mantém zeros à esquerda ainda presentes, hífens, letras, caixa e pontuação dos demais valores. Não converte NAOINF nem zero em S/N. A classificação é heurística e pode juntar grafias com significado diferente. A variante normalizada não recupera a grafia de origem.

| Alteração | Registros |
|---|---:|
| Número | 3.711.625 |
| Complemento | 8.437.429 |
| Ambos | 473.485 |
| Pelo menos um | 11.675.569 |

## Método

O leitor mede por bloco quantos bits podem ser substituídos, somando os códigos atuais dos números e o preenchimento da extensão X008. Retira a tabela atual de 2.574.598 bytes. O custo novo é a diferença de bits arredondada para cima em cada bloco, mais o novo dicionário compartilhado e os comprimentos dos códigos. O índice de offsets é reutilizado. Não se inclui outro cabeçalho de versão. MB significa 1.000.000 bytes.

O número inteiro é um símbolo textual. No complemento, cada espaço separa palavras, incluindo palavras vazias na versão sem normalização. Um sinal de última palavra faz parte do símbolo Huffman. Uma sequência conhecida como SALA 01 pode substituir o complemento inteiro. As frases são candidatas a partir de 100 ocorrências. O limite de entrada no dicionário aplica-se também às palavras e aos números. Cada entrada guarda comprimento em um byte e os bytes do texto. Cada árvore reserva dois comprimentos de código por entrada, incluindo o escape. O escape padrão guarda um byte de comprimento e os bytes literais.

## Projeções em MB para o arquivo inteiro

| Estratégia | Limite | Grafia original | Normalizado |
|---|---:|---:|---:|
| Uma árvore para ambos | 100 | 1.121,51 | 1.089,95 |
| Árvores por campo | 100 | 1.099,00 | 1.072,27 |
| Árvores para número, primeira palavra e demais palavras | 100 | 1.080,13 | 1.061,49 |
| Três árvores e frases | 1.000 | 1.098,35 | 1.081,20 |
| Três árvores e frases | 100 | 1.070,20 | 1.055,74 |
| Três árvores e frases | 10 | 1.059,75 | 1.045,31 |

Com limite 10, o dicionário normalizado tem 119.741 entradas e ocupa 1.612.337 bytes com as três tabelas. A diferença de 14,44 MB em relação à mesma estratégia sem normalização é o efeito da mudança da grafia. A [projeção anterior](endereco.md) de 1.096,34 MB usa outro algoritmo e alinhamento independente para o complemento.

## Reprodução

Na raiz, com o X008 e o arquivo temporário de complementos da mesma competência. Se necessário, execute primeiro o extrator descrito em [endereços](endereco.md).

```sh
bun lab/cnpj-raizes/numero-x008.ts
g++ -O3 -std=c++20 -Wall lab/cnpj-raizes/conjunto.cpp -o tmp/conjunto
tmp/conjunto
tmp/conjunto raros
```

No modo de comparação de escapes, os números de até nove dígitos usam um bit de tipo, quatro bits de comprimento e o mínimo de bits para o intervalo decimal da largura indicada. Os outros textos usam um bit de tipo e o literal. A alternativa por bytes usa uma árvore com 257 símbolos, incluindo o terminador.

| Limite normalizado | Literal (MB) | Decimal (MB) | Huffman por byte (MB) |
|---|---:|---:|---:|
| 10 | 1.045,31 | 1.045,12 | 1.040,37 |
| 100 | 1.055,74 | 1.054,62 | 1.044,66 |
| 1.000 | 1.081,20 | 1.075,55 | 1.057,00 |

A menor projeção foi 1.040.372.090 bytes, acréscimo de 88.547.860 bytes em relação ao X008 sem complemento. O corte de 100 com Huffman por byte economiza aproximadamente 1,09 MB nas tabelas e aumenta o total em 4,29 MB. Os escapes adicionais só foram testados na versão normalizada.

## Compressão contextual do complemento

A simulação de dezembro de 2026 usa os mesmos 74.791.845 registros, a normalização descrita acima, o limite de dez ocorrências e Huffman por byte para os escapes. Os dois controles usam as mesmas 119.741 entradas, inclusive as reservadas para frases quando elas são desativadas. Isso isola a variação na codificação. A variante sem frases poderia ter uma tabela menor se o vocabulário fosse reconstruído.

| Contexto | Com frases (MB) | Sem frases (MB) |
|---|---:|---:|
| Controle | 1.040,372 | 1.044,903 |
| 5 palavras | 1.039,451 | 1.042,620 |
| 16 palavras | 1.038,853 | 1.040,821 |
| 64 palavras | 1.038,567 | 1.039,785 |
| 64 palavras e tipo do número | 1.038,162 | 1.039,331 |

As cinco primeiras palavras são SALA, APT, APTO, BLOCO e QUADRA. O teste de 16 acrescenta LOTE, CASA, LOJA, CONJ, ANDAR, KM, LETRA, BOX, EDIF, COND e QD. Para 64, a seleção usa os termos do dicionário que mais antecedem outra palavra na amostra. A última configuração também seleciona a árvore inicial pelo número já decodificado (S/N, dígitos ou demais valores). Não há dependência entre registros.

O código contabiliza três bytes por identificador de contexto e usa a menor tabela adicional entre comprimentos densos e pares de identificador e comprimento. O tamanho projetado inclui o JSON externo, os dicionários e o arredondamento de cada bloco. A melhor variante reduz 5.006.435 bytes dos dados dos blocos e acrescenta 2.796.810 bytes às tabelas, poupando 2.209.625 bytes líquidos. Ainda seriam necessários 38.162.465 bytes para atingir 1 GB decimal (4,08 bits por estabelecimento em média). Esses números não são medições de um arquivo gerado nem de velocidade de busca.

Com os mesmos arquivos de entrada da seção de reprodução, compile novamente e execute:

```sh
g++ -O3 -std=c++20 -Wall lab/cnpj-raizes/conjunto.cpp -o tmp/conjunto
tmp/conjunto contexto
```

[Resultados em bytes](contexto-resultados.txt) e [implementação](contexto.hpp).
