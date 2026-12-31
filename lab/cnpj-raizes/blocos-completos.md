# Formato completo com complemento — dezembro de 2026

A simulação cobre os 74.791.845 estabelecimentos numéricos. Usa o X008, o JSON externo e o [complemento contextual](conjunto.md) com 64 palavras anteriores, contexto do número e frases. Os valores são MB decimais. O controle de oito reproduziu os 1.038.162.465 bytes do teste anterior. [Resultados em bytes para as 64 combinações](blocos-completos.csv).

| Registros por bloco | Base | Só índice esparso | Índice, raiz e telefone | Também removendo zeros |
|---:|---:|---:|---:|---:|
| 8 | 1.038,16 | 1.030,25 | 1.026,65 | 1.025,38 |
| 16 | 1.009,38 | 1.001,46 | 997,51 | 996,24 |
| 32 | 994,98 | 987,07 | 982,90 | 981,63 |
| 64 | 987,79 | 979,87 | 975,59 | 974,32 |

O índice foi gerado e relido. Os arquivos completos são projeções por contagem de bits, sem novo leitor ou benchmark de latência. O cálculo confere os tamanhos reais dos quatro arquivos Huffman anteriores, usa os bits da extensão X008 sem número e acrescenta a codificação conjunta por registro. As máscaras de oito posições continuam em subgrupos. Há alinhamento ao byte por bloco maior, separadamente para extensão e núcleo. A simulação inclui tabelas, offsets e códigos de presença, sem novos bytes para versionamento.

## Estratégias

- Índice esparso. Passou de 23.227.604 a 15.312.937 bytes. Cada uma das 97.657 páginas de 1.024 raízes tem contadores e um descritor de quatro bytes. Há 4.619 páginas vazias, 23.578 cheias, 55.379 com listas de posições presentes ou ausentes de dez bits e 14.081 com mapa denso. Todas foram reconstruídas e comparadas. A lista ordenada de outras ordens é idêntica. O índice experimental está em `tmp/indice-raizes-esparso.bin`.
- Repetições. Cada cópia só usa o registro imediatamente anterior dentro do bloco. Cada estratégia usa uma máscara Huffman por oito registros com 256 bytes de tabela. Para mesma raiz, a cópia suprime os símbolos de qualificação e das quatro datas fiscais quando todos os códigos coincidem, mantendo as máscaras originais. Para o telefone, copia o primeiro telefone com DDD se presente e idêntico. Para o endereço, exige CEP, número e complemento iguais e suprime os códigos de número e complemento. Não usa referências globais.
- Com blocos de 32, são 2.963.755 oportunidades de cópia de raiz com símbolos a economizar, 1.189.200 de telefone e 302.535 de endereço. Isoladamente, raiz e telefone poupam 0,93 e 3,24 MB. A cópia de endereço aumenta o tamanho em 0,90 MB após as máscaras. Foi descartada em todos os tamanhos.
- A normalização anterior de S/N e espaços foi mantida. A variante adicional reduz palavras do complemento formadas apenas por dígitos, preservando um zero quando todos são zero. Altera mais 4.777.252 complementos em relação à base normalizada, com economia de cerca de 1,27 MB. O total de registros com alteração em pelo menos um campo passa de 11.675.569 para 13.936.577. A grafia original não é recuperável nessas variantes.

## Reprodução

Na raiz, com os insumos de [endereços](conjunto.md), o binário de 20 bytes, C102, X008 e os quatro arquivos H008, H016, H032 e H064 da mesma competência. Execute em sistema little-endian.

```sh
bun lab/cnpj-raizes/numero-x008.ts
bun lab/cnpj-raizes/extensao.ts
g++ -std=c++20 -O3 -Wall lab/cnpj-raizes/conjunto.cpp -o tmp/blocos-end
tmp/blocos-end blocos
g++ -std=c++20 -O3 -Wall lab/cnpj-raizes/blocos.cpp -o tmp/testar-blocos
tmp/testar-blocos
```

Na saída do simulador o perfil 1 preserva os zeros e o 2 os remove. As oito combinações seguintes às contagens de cópias seguem a ordem de máscaras de 0 a 7, com bits de valor 1 para raiz, 2 para telefone e 4 para endereço. O último total aplica o índice esparso à menor combinação.

A implementação posterior do bloco de 32 está documentada no [relatório de evolução](../../docs/evolucao-cnpj-binario.md).
