# Alternativas ao C102 em dezembro de 2026

O estudo percorre os 74.791.845 registros do [C102](README.md). Mantém o índice de raízes e ordens, os quatro dicionários, o cabeçalho e os 12.929 bytes do JSON externo. O total de referência é 982.487.321 bytes. MB significa um milhão de bytes. Os totais alternativos contabilizam os dados e as tabelas descritas, sem um novo cabeçalho de versão.

| Estratégia | Bytes | Como foi obtido |
|---|---:|---|
| C102 | 982.487.321 | Arquivos existentes |
| 96 bits e exceções de telefone | 948.332.268 | Dimensionamento |
| Zstd 3 por planos de bytes, 512 registros | 827.567.355 | Compressão real |
| Zstd 3 sobre C102, 512 registros | 811.955.865 | Compressão real |
| Huffman e previsão de DDD, 8 registros | 791.240.605 | Contagem de bits |
| Huffman e previsão de DDD, 32 registros | 760.127.136 | Contagem de bits |
| Huffman e previsão de DDD, 128 registros | 752.348.839 | Contagem de bits |
| Huffman, DDD e diferenças de datas, 32 registros | 662.205.473 | Contagem de bits |

Os blocos têm 4 bytes por posição inicial e o último termina no fim do arquivo. O índice de raízes localiza a posição como antes. No C102 e na alternativa de 96 bits há acesso direto ao registro. Huffman requer ler desde o início do bloco até o alvo. Zstd descompacta um bloco inteiro. Não foram medidos tempos de consulta dessas variantes.

## Técnicas reaproveitadas

- [Range CEP](../range-cep/README.md) usa Huffman e prevê o DDD pelo CEP. Aqui, o DDD mais frequente por prefixo de quatro dígitos é calculado na própria base, com uma entrada adicional para CEP ausente. São 10.001 bytes. A previsão acerta 54.086.800 dos 58.472.566 telefones presentes. Em Huffman há um bit de presença, 28 bits para o componente local com a indicação do nono dígito, um bit de divergência e, se necessário, sete bits para o DDD. Na alternativa fixa, zero indica ausência, valores de 1 a 200 milhões são locais e os valores seguintes apontam para exceções de cinco bytes com o telefone completo.
- [Autocomplete](../../docs/autocomplete-format.md) usa diferenças entre datas. A variante de 32 registros começa com 16 bits de data absoluta e codifica diferenças consecutivas de abertura módulo 65.536. Para a data da situação, um símbolo especial copia a abertura em 25.089.356 registros. As duas tabelas de datas originais foram mantidas no custo, mesmo que a de abertura possa ser removida.
- [Bitmap local](../bitmap-local/README.md) usa blocos independentes. O estudo com Zstd comprime e descomprime cada bloco em memória, comparando os bytes. Uma variante reúne os 12 bytes e os seis bits extras por registro. A outra separa os campos em planos de bytes. Nenhum arquivo Zstd completo foi publicado.
- O dimensionamento Huffman usa um byte por comprimento de código canônico, frequências globais, arredondamento por bloco e todos os deslocamentos. Não há arquivo Huffman nem decodificador validado. Os comprimentos médios foram 10,70 bits para o grupo cadastral, 17,41 para CEP, 13,23 para abertura e 11,52 para situação. Com diferenças e cópia, a abertura consome 5,55 bits de diferenças mais 0,50 de reinícios por registro, e a situação 8,22 bits.
- O uso de um módulo primo para distribuir chaves não reduz o número de valores a representar. O índice existente já explora a ordem das raízes. Permutar as chaves prejudicaria a localidade das datas e exigiria uma forma de recuperar a ordem original.

## Reprodução

Na raiz do projeto, com o C102 gerado e libzstd instalada, execute os comandos abaixo sem desativar as asserções.

```sh
g++ -std=c++17 -O3 -Wall lab/cnpj-raizes/estrategias.cpp -lzstd -o tmp/estrategias
tmp/estrategias
```
