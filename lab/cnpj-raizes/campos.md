# Campos adicionais no Huffman de oito registros

Dimensionamento de dezembro de 2026 sobre 74.791.845 CNPJs numéricos. A base H008 com o JSON externo ocupa 702.315.918 bytes. Fax, país e município foram excluídos. Nenhum binário de distribuição foi alterado.

| Campo | Huffman simples (bytes adicionais) | Com máscara (bytes adicionais) |
|---|---:|---:|
| Motivo | 19.909.729 | 19.053.104 |
| Qualificação do responsável | 16.099.908 | 14.920.487 |
| Situação especial | 9.359.652 | 1.197.242 |
| Data da situação especial | 9.524.844 | 1.362.628 |
| Opção pelo Simples | 85.355.332 | 83.738.928 |
| Exclusão do Simples | 43.968.910 | 43.041.601 |
| Opção pelo MEI | 67.691.903 | 65.868.331 |
| Exclusão do MEI | 36.456.404 | 34.480.695 |
| Número do endereço | 100.779.230 | 100.817.697 |
| Telefone 2 com DDD | 36.816.816 | 25.662.396 |

O melhor dos dois métodos para cada coluna usa máscara em todas, exceto número. A máscara indica as posições que diferem do valor mais frequente e também é codificada por Huffman. As exceções usam outra árvore. Situação especial e sua data aparecem em 41.899 registros cada. O segundo telefone é dividido entre DDD com prefixo e os quatro últimos caracteres. O número do endereço preserva os 314.385 valores distintos encontrados no SQLite.

| Cenário com os campos atuais | Bytes totais estimados |
|---|---:|
| Motivo, qualificação, situação especial e data | 738.843.729 |
| Os quatro acima, número e segundo telefone | 865.284.454 |
| Os quatro primeiros e as quatro datas tributárias | 965.961.877 |
| Todos exceto número do endereço | 991.625.155 |
| Todos exceto segundo telefone | 1.066.742.733 |
| Todos os dez | 1.092.402.742 |

O cálculo usa comprimentos Huffman sobre a base inteira, aproveita a folga real ao fim de cada bloco e arredonda uma vez por bloco. As tabelas incluem 4 bytes de contagem e por símbolo 4 bytes de comprimento, texto e 1 byte de comprimento Huffman. Cada máscara acrescenta 256 comprimentos e 4 bytes para a moda. Os offsets de 32 bits existentes são reutilizados. Ausência de linha no Simples equivale a datas zero. Valores SQLite são lidos como texto, com nulo equivalente a vazio. Os custos não incluem novos metadados de versão. Trata-se de contagem de bits, sem gerar ou cronometrar um leitor ampliado.

## Reprodução

Execute na raiz com os SQLite em `tmp/json-lab-202612`, o binário de 20 bytes e o H008. Reserve 3,3 GB temporários para os identificadores. Os cenários usam uma máscara com bits de 0 a 9 na ordem da tabela.

```sh
bun lab/cnpj-raizes/folgas.ts
g++ -O3 -std=c++17 -Wall lab/cnpj-raizes/campos.cpp -lsqlite3 -o tmp/campos
g++ -O3 -std=c++17 -Wall lab/cnpj-raizes/mascaras.cpp -o tmp/mascaras
tmp/campos > tmp/h008-custos.txt
tmp/mascaras > tmp/h008-mascaras.txt
```
