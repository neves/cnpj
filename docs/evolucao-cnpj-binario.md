# Evolução do arquivo binário de CNPJs

## Escopo e medidas

Em dezembro de 2026 a seleção contém 74.791.845 estabelecimentos ativos e inativos. Raiz e ordem precisam ser numéricas. O registro alfanumérico 00.000.000/E08G-12 fica de fora. A sequência crescente por raiz e ordem é a referência para todos os testes. O DV pode ser recalculado. O limite de 1 GB significa 1.000.000.000 bytes e cada MB contém 1.000.000 bytes. Os totais dos formatos com dicionários incluem o JSON externo, salvo indicação contrária.

| Etapa | MB | Decisão ou descoberta |
|---|---:|---|
| Chave, 5 bytes | 373,96 | Raiz × 10.000 + ordem cabe em 40 bits. |
| 7 bytes | 523,54 | Abertura diária desde 01/01/1890. O valor 65.535 significa ausência. |
| 8 bytes | 598,33 | Situação, matriz ou filial, porte, Simples e MEI em um byte. |
| 12 bytes | 897,50 | CEP em 27 bits. Cinco bits reservados para o CNAE. |
| 20 bytes | 1.495,85 | CNAE, telefone, natureza e data da situação. O binário sozinho ocupa 1.495.836.900 bytes. |
| Índice de raízes | 1.145,12 | Índice separado e 15 bytes cadastrais na ordem original. |
| C102 | 982,49 | Dicionários com índices fixos e 102 bits por cadastro. |
| H032 | 662,21 | Huffman canônico, diferenças de abertura, cópia de datas e DDD previsto pelo CEP. |
| H008 | 702,32 | Oito registros por bloco para reduzir o tempo de decodificação. |
| X008 | 951,82 | Mais dez campos, incluindo número e segundo telefone. |
| X008 com complemento contextual | 1.038,16 | Projeção com normalização, 64 contextos e tipo de número. |
| Completo de 32 registros | 982,90 | Arquivo gerado com índice esparso e cópia local de dados da raiz e do telefone. |

## Da chave ao índice esparso

O [rateio dos 160 bits](espaco-cnpjs-2026-12.md) mostra que a chave ocupava 25% do registro. Há 71.476.473 raízes, todas com ordem 0001. Apenas 1.429.573 têm múltiplos estabelecimentos. O [índice de raízes](../lab/cnpj-raizes/README.md) representa 0001 com um bit e faz busca binária das demais 3.315.372 ordens dentro de páginas de 1.024 raízes. A ordem 0001 não determina a condição de matriz. O índice de 23,23 MB passou a 15,31 MB ao armazenar listas das posições presentes ou ausentes nas páginas esparsas e omitir mapas uniformes.

## Compactação e acesso aleatório

O C102 combinou 124.625 grupos cadastrais, 1.264.457 CEPs e dois dicionários de datas. Cada registro usa 12 bytes consecutivos e seis bits em outra seção. O limite de 17 bits para os grupos já estava 95% ocupado. A [comparação de estratégias](../lab/cnpj-raizes/estrategias.md) mediu Zstd por blocos (811,96 MB) e planos de bytes (827,57 MB). Huffman contextualizado por campo preservou o acesso por bloco e ocupou menos. Distribuir as chaves por módulo primo perderia a ordem que ajuda a comprimir as datas.

A primeira abertura de cada bloco é absoluta. As seguintes usam diferenças módulo 65.536. A data de situação repete a abertura em 25.089.356 registros. O prefixo de quatro dígitos do CEP prevê aproximadamente 92,5% dos DDDs presentes. Divergências guardam o DDD real. O código de telefone representa os formatos admitidos pelo arquivo de 20 bytes. Dados ausentes e formatos rejeitados naquela etapa não podem ser reconstruídos.

Os [testes de 4 a 64 registros](../lab/cnpj-raizes/README.md) mostraram o custo de percorrer blocos maiores. No núcleo H008, a consulta completa levou 3,30 µs e no H032, 6,01 µs nas medianas históricas. Esses números não medem o leitor com todos os campos.

## Informações adicionais e endereço

O [estudo dos campos](../lab/cnpj-raizes/campos.md) motivou máscaras Huffman de oito posições para repetições. O [X008](../lab/cnpj-raizes/x008.md) inclui motivo, qualificação, situação especial e data, quatro datas fiscais, segundo telefone e número. A cópia de datas iguais superou a diferença em dias. Datas anteriores à abertura também existem, inclusive 526 baixas. Fax, país e município ficaram fora por escolha de escopo.

A [análise de endereço](../lab/cnpj-raizes/endereco.md) encontrou 314.385 números distintos e 30.642.856 complementos preenchidos. Com os dois campos separados, a projeção era 1.096,34 MB. O [dicionário conjunto](../lab/cnpj-raizes/conjunto.md) usa palavras, frases e escapes Huffman por byte. A normalização de variantes de S/N e espaços altera a grafia de 11.675.569 endereços. Não há como recuperar a escrita original desses casos. Os zeros à esquerda existentes no complemento são preservados. Removê-los alteraria 4.777.252 complementos por apenas 1,27 MB de economia.

A [simulação de 64 combinações](../lab/cnpj-raizes/blocos-completos.md) apontou 997,51 MB em blocos de 16, 982,90 MB em 32 e 975,59 MB em 64. A cópia do endereço completo encareceu o resultado e foi descartada. A versão escolhida usa blocos de 32 e subgrupos de oito nas máscaras. A margem de armazenamento vale para esta competência. Não demonstra capacidade até 2032 nem garante uma única requisição HTTP remota.

## C032 implementado

O [montador](../lab/cnpj-raizes/completo.cpp) combina o núcleo H032 e as colunas do X008 com o [codificador contextual](../lab/cnpj-raizes/contexto.hpp). O arquivo `tmp/cnpjs-c032.bin` mede 982.886.200 bytes. O [dicionário de CNAEs, naturezas e DDDs](../lib/cnpjs/dicionarios.json) acrescenta 12.929 bytes. Os 982.899.129 bytes confirmam a simulação, equivalem a 13,14 bytes por estabelecimento e deixam 17.100.871 bytes até 1 GB decimal.

O [leitor Bun](../lab/cnpj-raizes/huffman.ts) localiza a posição no índice esparso, divide por 32 e lê um deslocamento absoluto de quatro bytes. São 2.337.246 blocos, com cinco registros no último. O tamanho em bytes varia. Cada bloco começa com até quatro grupos de máscaras e símbolos das colunas adicionais. Depois vêm números e complementos, alinhamento ao byte, núcleo cadastral e novo alinhamento. As cópias nunca atravessam a fronteira do bloco.

O endereço usa um dicionário compartilhado, 69 árvores canônicas e uma árvore de bytes para textos raros. A primeira palavra depende da classe do número. As seguintes usam a palavra anterior quando ela está entre os 64 contextos selecionados. Cada símbolo informa se termina o campo. A consulta completa decodifica a extensão do bloco e percorre o núcleo até a posição solicitada.

### Reprodução

Os tamanhos e deslocamentos do experimento são específicos de dezembro de 2026. Parta dos intermediários da [simulação de blocos](../lab/cnpj-raizes/blocos-completos.md), incluindo o índice esparso e as máscaras de cópia. Execute na raiz em sistema little-endian. A consulta usa os 12 dígitos numéricos de raiz e ordem, sem DV.

```sh
g++ -std=c++20 -O3 -Wall lab/cnpj-raizes/conjunto.cpp -o tmp/conjunto
tmp/conjunto c032
g++ -std=c++20 -O3 -Wall lab/cnpj-raizes/completo.cpp -o tmp/completo
tmp/completo
bun lab/cnpj-raizes/huffman.ts validar c032
bun lab/cnpj-raizes/verificar-c032.ts
bun lab/cnpj-raizes/huffman.ts buscar 000000000001 c032
bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman c032 5
bun lab/cnpj-raizes/benchmark-compacto.ts posicao huffman c032 5
```

### Validação e tempo de consulta

A validação integral conferiu 74.791.845 posições, os 15 bytes cadastrais, os valores da extensão e os complementos normalizados com as respectivas fontes. O [teste de acesso em ordem inversa com salto de 997](../lab/cnpj-raizes/verificar-c032.ts) também conferiu 143.402 consultas de ausência e entradas inválidas, sem falsos positivos.

O [benchmark Bun](../lab/cnpj-raizes/benchmark-compacto.ts) usou cache aquecido, 10 mil consultas de aquecimento e chaves existentes pseudoaleatórias com semente 202612. As medidas são as medianas das médias de cinco rodadas locais. A consulta completa inclui a montagem do objeto. A inicialização, a serialização JSON e a rede ficam fora do tempo.

| Operação | µs por consulta | Consultas/s | Consultas concluídas por rodada |
|---|---:|---:|---|
| Posição | 0,283 | 3.529.380 | 100.000 nas cinco |
| Completa | 27,91 | 35.828 | 782, 1.125, 1.361, 1.402 e 1.363 |

O limite de 37,982379 ms foi verificado após cada consulta. Todas as rodadas completas pararam ao ultrapassá-lo. A média por rodada variou entre 27,11 e 48,60 µs. Considerando apenas as primeiras 500 chaves comuns, a mediana das médias foi 27,60 µs. Os [resultados brutos](../lab/cnpj-raizes/consulta-c032.jsonl) registram o progresso e o tempo de cada rodada.

### Otimização do leitor C032

O leitor passou a usar posições em bits relativas ao início do bloco, a classificar os números do dicionário na abertura e a montar somente o complemento solicitado. Ainda percorre os símbolos de endereço para localizar o núcleo. Telefones intermediários são pulados quando o próximo registro não depende deles.

Em [cinco novas rodadas por versão](../lab/cnpj-raizes/otimizacao-c032.jsonl), com o mesmo protocolo e arquivo, a mediana das médias caiu de 27,72 para 17,87 µs, redução de 35,5%. Nas primeiras 500 chaves comuns, caiu de 27,90 para 18,08 µs. Todas as rodadas atingiram o limite de tempo. O leitor otimizado completou entre 1.956 e 2.165 consultas por rodada. A comparação dos objetos completos com o leitor anterior passou para 50 mil consultas C032 e mil em cada um dos formatos X008 e H032. Esta verificação foi amostral.

### Tabelas diretas e índice auxiliar em RAM

O leitor aceita `abrirHuffman(buffer, 14)` e permite chamar `leitor.prepararIndice()` uma vez por instância C032. O padrão continua em 12 bits sem índice auxiliar. A largura maior se aplica a alfabetos com mais de 4.096 símbolos. O índice armazena cinco posições de 16 bits por bloco, quatro para os grupos de oito endereços e uma para o núcleo. São 23.372.460 bytes adicionais em RAM. A leitura ainda percorre as colunas até o grupo solicitado e o núcleo até o registro. Nenhum byte foi acrescentado ao arquivo.

| Bits | Tabelas diretas (MB) | Sem índice (µs) | Com índice (µs) | Construção do índice (s) |
|---:|---:|---:|---:|---:|
| 12 | 1,59 | 20,81 | 19,35 | 19,66 |
| 14 | 5,52 | 19,46 | 13,26 | 19,39 |
| 16 | 21,25 | 22,21 | 20,01 | 20,93 |
| 18 | 84,16 | 25,21 | 18,08 | 25,86 |

Os valores de memória contabilizam os vetores das tabelas diretas e do índice, sem incluir o restante do processo. A abertura do leitor levou de 0,54 a 0,60 s, separadamente da construção do índice. As medidas de preparação são únicas por largura. Cada processo mediu primeiro sem índice e depois com índice. As condições da máquina e o aquecimento podem afetar a comparação. A referência de 12 bits nesta execução foi mais lenta que os 17,87 µs históricos.

Os [dados brutos](../lab/cnpj-raizes/tabelas-c032.jsonl) incluem cinco rodadas por cenário, todas interrompidas ao superar 37,982379 ms. As medianas das médias usam de 500 a 2.873 consultas por rodada. Para as primeiras 500 chaves comuns, as medianas foram 20,21 µs na referência e 13,57 µs com 14 bits e índice. Cada configuração passou pela comparação de 10 mil objetos completos com a leitura de 12 bits sem índice, incluindo as extremidades da base.

```sh
for bits in 12 16 18 14; do
  bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman c032 5 "$bits" indice
done
```

### Índice persistido e CLI local

O [gerador do índice](../lab/cnpj-raizes/persistente.ts) grava `tmp/cnpjs-c032.bin.idx` por substituição atômica. São 23.372.460 bytes de posições nativas little-endian e 24 bytes de cabeçalho com versão e somas xxHash64 da base e das posições. A base, o JSON e o índice totalizam 1.006.271.613 bytes. O executável local ocupa mais 809.064 bytes nesta compilação.

O [servidor Bun](../lab/cnpj-raizes/servidor.ts) abre a base com tabelas de 14 bits, confere as somas e mapeia o índice. Uma execução de geração levou 23,14 s e a preparação do servidor levou 0,93 s após o início do script. Gere novamente o índice após substituir a base e reinicie o servidor. A abertura falha se o índice divergir. O [cliente C](../lab/cnpj-raizes/cli.c) precisa do servidor ativo no mesmo diretório privado XDG_RUNTIME_DIR e usa um socket Unix local.

Na raiz do projeto, em Linux, prepare uma vez e inicie o servidor em primeiro plano.

```sh
gcc -O3 -Wall -static -s lab/cnpj-raizes/cli.c -o tmp/cnpj
bun lab/cnpj-raizes/persistente.ts
bun lab/cnpj-raizes/servidor.ts
```

Em outro terminal, consulte ou rode o teste.

```sh
tmp/cnpj 00.000.000/0001-91
python3 lab/cnpj-raizes/benchmark-cli.py
```

O cliente aceita os 12 dígitos sem DV ou o CNPJ completo com ou sem pontuação. Confere o DV quando fornecido e rejeita letras. Os códigos de saída são 0 para encontrado, 1 para ausente, 2 para entrada inválida e 3 para falha de comunicação.

O [benchmark](../lab/cnpj-raizes/benchmark-cli.py) cria um processo por consulta com posix_spawn e mede até a leitura integral do JSON por pipe e o encerramento do processo. Exclui a inicialização do servidor, o shell, a renderização do terminal e a conferência posterior do JSON. Após 30 chamadas de aquecimento, as dez rodadas foram interrompidas ao ultrapassar 37,982379 ms cada. Entre as [645 chamadas](../lab/cnpj-raizes/cli.jsonl), 643 ficaram abaixo de 1 ms. A mediana foi 0,542 ms, o P95 foi 0,733 ms, o P99 foi 0,855 ms e o máximo foi 1,123 ms. Uma verificação separada comparou 10 mil objetos completos do leitor persistido com o leitor de 12 bits sem índice auxiliar, sem divergências.
