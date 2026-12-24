# Consulta por intervalo com CEP e telefones

Veja o [objeto gerado e o cliente HTTP de dezembro de 2026](PAGINAS.md) para os resultados finais dos experimentos abaixo.

Veja a [retomada do experimento completo](RETOMADA.md) para reproduzir a última versão, verificar os arquivos locais e consultar as pendências.

Experimento local de dezembro de 2026. Reproduza na raiz com os 40 mil arquivos C5/C6. Use Linux little-endian, inteiros unsigned de 32 bits e asserções habilitadas. Os programas sobrescrevem os resultados temporários. Reserve 5 GB de disco e 5 GB de RAM.

```sh
set -e
mkdir -p tmp/range-cep
for prog in extract sim cost pack; do
  g++ -std=c++17 -O3 -fopenmp lab/range-cep/$prog.cpp -lz -o tmp/range-cep/$prog
  tmp/range-cep/$prog
done
```

A extração recupera datas absolutas, flags cadastrais, natureza, CNAE, situação/motivo, CEP e telefones com DDD. O bit de abreviação do nome é descartado. O número do imóvel fica de fora porque 8.973.290 valores têm caracteres não numéricos e outros 2.344.547 começam com zero e têm mais de um dígito. Os telefones reproduzem a normalização do autocomplete, com dez dígitos. CEP ausente tem símbolo zero. Para um CEP presente, recomponha o inteiro e exiba oito dígitos com zeros à esquerda.

O simulador testa de 450 mil a 1,5 milhão de blocos de ordem 0001 em passos de 10 mil e de 30 a 115 mil blocos de outras ordens em passos de mil. Imprime melhorias de tamanho com pico de até 1.024 bytes. As colunas são grupo, variante, quantidade de blocos, bytes por bloco e bytes totais. O empacotador usa os parâmetros da variante completa desta competência. Recalcule para cada nova versão.

| Variante | Ordem 0001 | Outras ordens | Bytes totais |
|---|---:|---:|---:|
| 0. Cadastrais | 490.000 × 807 | 54.000 × 916 | 444.894.000 |
| 1. Mais CEP | 690.000 × 932 | 71.000 × 983 | 712.873.000 |
| 2. Mais telefone 1 | 1.000.000 × 877 | 93.000 × 973 | 967.489.000 |
| 3. Mais telefone 2 | 900.000 × 1.015 | 93.000 × 1.011 | 1.007.523.000 |

A tabela acima registra a referência com datas de 16 bits. O empacotador atual conserva os 900.000 e 93.000 blocos da variante 3 e recalcula os comprimentos máximos após aplicar o escape. Os arquivos date-0.bin e date-1.bin têm 495.553.500 bytes cada. A leitura exige o mesmo dicionário experimental para os outros campos.

## Datas com escape

Para abertura e situação, os códigos de 0 a 32.765 indicam dias desde 16/08/1945 até 01/05/2035. O código 32.767 significa ausência. O código 32.766 é seguido pelos 16 bits originais em dias desde 23/10/1891. A extensão também serve para datas futuras. Apenas na situação cadastral, 01/01/1901 é tratada como ausente. As datas de abertura desse dia são preservadas.

O teste percorre os 65.536 valores de entrada e confere o número de bits e a decodificação. Em dezembro de 2026 há 764 extensões de abertura e uma de situação. As datas ocupam 215,71 MiB antes do preenchimento. Os dois arquivos somam 991.107.000 bytes.

## Leitura da variante 3 com escape

O cliente deve ter o dicionário Huffman da versão (521.112 bytes, fora dos totais). Cada uma das seis árvores tem contagem de nós uint32 e triplas uint32 de valor, filho esquerdo e filho direito. A raiz é o último nó. Dois filhos zero indicam folha. Os bits são lidos a partir do menos significativo de cada byte, montando os inteiros do bit mais alto para o mais baixo.

Após validar os DVs, use a raiz decimal R e a ordem O em base 36. Para O = 1, use B = R mod 900000. Leia 998 bytes a partir de piso(B/2) × 998. Percorra as raízes B, B + 900000 e assim por diante até o limite de oito dígitos. Cada bit de presença ligado é seguido pelo registro correspondente.

Para as demais ordens use B = (R + 7919 × (O − 1)) mod 93000. Leia 999 bytes a partir de 449100000 + piso(B/2) × 999. O primeiro byte é a contagem. Cada registro começa por piso(R/93000) em 11 bits e O em 21 bits. Compare ambos para confirmar a identidade.

Nos dois casos o arquivo é B mod 2. Use Range com fim inclusivo igual ao início mais o tamanho menos um. Para os demais campos veja Bits::write. O empacotador verifica cada bloco em memória contra os dados extraídos ao gravá-lo. O teste é local e não mede o comportamento HTTP do CDN.

## Variante sem dicionário no cliente

Use os mesmos arquivos raw do extract. Não é preciso executar sim, cost ou pack para esta variante. Compile com asserções habilitadas.

```sh
set -e
mkdir -p tmp/range-cep
for prog in extract direct-sim direct-pack; do
  g++ -std=c++17 -O3 -fopenmp lab/range-cep/$prog.cpp -lz -o tmp/range-cep/$prog
done
tmp/range-cep/extract
tmp/range-cep/direct-sim
tmp/range-cep/direct-pack 1260000 109000
```

A simulação busca o menor produto entre número e comprimento de blocos, limitado a 1.024 bytes por bloco. Testa 1.100.000 a 1.800.000 em passos de 10.000 para a ordem 0001 e 95.000 a 180.000 em passos de 1.000 para as demais. O primeiro número de blocos precisa ser múltiplo de três para o empacotador. O mínimo observado de dezembro de 2026 satisfaz essa condição. Recalcule os parâmetros para outras competências.

| Grupo | Blocos | Bytes por bloco | Total em bytes |
|---|---:|---:|---:|
| Ordem 0001 | 1.260.000 | 1.017 | 1.281.420.000 |
| Demais ordens | 109.000 | 988 | 107.692.000 |
| Total | | | 1.389.112.000 |

Cada consulta lê um bloco do arquivo direct-(B mod 3).bin. Para ordem 0001, B = R mod 1260000 e o início é piso(B/3) × 1017. Percorra as raízes B + k × 1260000 abaixo de 100 milhões com um bit de presença seguido do registro, se houver.

Para outras ordens, B = (R + 7919 × (O − 1)) mod 109000 e o início é 427140000 + piso(B/3) × 988. O primeiro byte é a quantidade de registros. Para cada registro, leia o quociente piso(R/109000) em 10 bits e a ordem em 5 bits. Valores 0 a 30 representam as ordens decimais 0002 a 0032. Converta os quatro caracteres para base 36 antes de comparar com O. O código 31 é seguido de O original em 21 bits. Compare quociente e ordem para identificar o registro.

As datas usam o escape descrito acima. Os campos seguem esta sequência em bits, sem alinhamento entre registros.

- Data de abertura, 15 ou 31.
- Flags e natureza, 15. Os sete bits baixos são os bits 0 a 6 da coluna 2 do autocomplete. Os oito altos vêm da coluna 3.
- CNAE, 24.
- Indicador de inatividade, 1. Se ligado, seguem situação × 100 + motivo em 10 bits e data da situação. Caso contrário, a situação é 02. A tabela de pares do C6 só é usada na geração.
- CEP, 27. Zero indica ausência.
- Para cada um dos dois telefones, 1 bit de presença seguido de 34 bits quando presente.

O tamanho inclui preenchimento. O empacotador compara a decodificação de cada bloco em memória com a entrada ao gravar. O experimento não publica os arquivos e não testa o CDN.

## Apenas ativos em arquivos separados

Com os mesmos arquivos raw e os executáveis direct-sim e direct-pack recompilados, execute na raiz do projeto.

```sh
tmp/range-cep/direct-sim --active
tmp/range-cep/direct-pack 600000 39000 --active
```

O filtro seleciona a situação 02 nas duas categorias. O formato direto omite o indicador de inatividade e os campos exclusivos das inativas. Uma ausência pode indicar um CNPJ inativo ou inexistente. O campo matriz/filial continua nas flags. A separação física é por ordem.

O simulador testa de 400.000 a 950.000 blocos em passos de 2.500 para a ordem 0001 e de 30.000 a 85.000 em passos de 250 para as demais.

- ativas-0001.bin usa B = R mod 600000. Leia 1.012 bytes em B × 1012. As raízes avançam em passos de 600.000.
- ativas-demais.bin usa B = (R + 7919 × (O − 1)) mod 39000. Leia 1.024 bytes em B × 1024. O quociente piso(R/39000) ocupa 12 bits. As ordens usam o escape da variante direta.

Para manter cada objeto abaixo de 512 MB, divida o primeiro arquivo em duas partes de 303.600.000 bytes. A parte é piso(B/300000) e o início local é (B mod 300000) × 1012. O arquivo das demais ordens permanece inteiro.

## Dicionário de 1.020 bytes para ativas de ordem 0001

Com os arquivos raw do extract, execute na raiz com asserções habilitadas.

```sh
g++ -O3 -std=c++17 lab/range-cep/tiny.cpp -o tmp/range-cep/tiny
tmp/range-cep/tiny
```

O dicionário tiny.dict guarda 32 combinações de natureza e flags de 15 bits e 320 CNAEs de 24 bits. Os valores estão em ordem de frequência decrescente, com desempate pelo menor valor. O cliente precisa da tabela da mesma versão, que pode ser embutida em 1.020 bytes binários. O código do leitor fica fora dessa conta. Não há árvore Huffman. A primeira combinação recebe 00 e a segunda 01. O prefixo 10 precede dois bits de índice para as quatro seguintes. Para as demais entradas, leia sete bits no total e subtraia 90 do valor. O prefixo 11111 indica que seguem os 15 bits originais. Para CNAE, 0 precede seis bits de índice, 10 precede oito bits de índice somados a 64 e 11 precede os 24 bits originais. Datas, CEP e telefones seguem o formato direto de ativos.

A busca de 400.000 a 750.000 blocos em passos de 1.000 encontrou 454.000 blocos de 1.010 bytes em dezembro de 2026. Leia tiny.bin em (R mod 454000) × 1010, avançando as raízes em passos de 454000 dentro do bloco. O arquivo ativas-demais.bin é reutilizado sem alterações. Se concatenado após tiny.bin, some 458.540.000 ao início do intervalo das demais ordens.

## Huffman canônico para ativas de ordem 0001

Execute na raiz após extract, com asserções habilitadas.

```sh
g++ -O3 -std=c++17 lab/range-cep/canonical.cpp -o tmp/range-cep/canonical
tmp/range-cep/canonical
```

A busca considera até 128 combinações de natureza e flags e 600 CNAEs em ordem de frequência. Para cada campo, agrupa o restante em um símbolo de escape seguido do valor original. Minimiza a soma de bits desses dois campos sob o limite de 8.192 bits de tabela, antes de dimensionar os blocos na mesma grade do tiny.cpp. A tabela inclui 49 combinações e 404 CNAEs em 8.190 bits mais dois de preenchimento. O limite vale para o dicionário serializado, sem código ou memória de execução.

Em canonical.dict, cada alfabeto começa com a quantidade de símbolos explícitos em 10 bits e o comprimento do escape menos um em 4 bits. Para cada valor em ordem crescente, leia um seletor de 2 bits para a largura 4, 10, 16 ou 24, a diferença para o valor anterior (inicialmente zero) nessa largura e o comprimento menos um em 4 bits. Atribua os códigos canônicos por comprimento e depois por valor, com o escape após os valores de mesmo comprimento. O programa relê a tabela do disco e verifica os 27.601.301 registros ao montar os blocos.

Em canonical.bin, leia 1.023 bytes em (R mod 441000) × 1023 e avance as raízes em passos de 441000. Os demais campos seguem tiny.cpp. As outras ordens usam ativas-demais.bin sem alteração.

## Huffman com prefixos de CEP e telefone

Partindo dos mesmos arquivos raw, execute na raiz com C++20 e asserções habilitadas.

```sh
g++ -std=c++20 -O3 -march=native lab/range-cep/prefix.cpp -o tmp/range-cep/prefix
tmp/range-cep/prefix | tee tmp/range-cep/prefix.log
```

O gerador testa limites de 1 a 5 KiB na ordem 1, 5, 2, 3, 4. Grava os cinco dicionários e gera e verifica os binários de 1 e 5 KiB. Os três cenários intermediários usam as contagens exatas dos bits codificados por registro e o maior bloco para calcular o tamanho com preenchimento. A saída budget mostra o custo dos quatro campos em bits, seguido por quatro triplas (dígitos de prefixo, entradas, bits de tabela) e o tamanho serializado. Para cada limite, a última linha blocks traz a melhor configuração encontrada (blocos, bytes por bloco, bytes no arquivo).

As quatro tabelas seguem a ordem flags/natureza, CNAE, CEP e telefone. O formato deriva do Huffman canônico acima, com 12 bits para o número de entradas por tabela e 3 bits antes de cada tabela de prefixos para a quantidade de dígitos. Ambos os telefones compartilham a tabela, preservando um bit de presença por campo. Um prefixo conhecido é seguido do sufixo decimal em largura fixa suficiente para todos os valores. O escape guarda o valor completo em 15, 24, 27 ou 34 bits conforme o campo. CEP e telefones têm oito e dez dígitos, respectivamente, incluindo zeros à esquerda.

A busca usa prefixos de 1 a 5 dígitos para CEP e 2 a 6 para telefone. Considera os valores mais frequentes, até 256 combinações de flags, 2.000 CNAEs e 3.400 prefixos por tabela, com passos de 1, 4 e 16 a partir de 1, 256 e 1.024 entradas. Descarta códigos maiores que 16 bits. A programação dinâmica minimiza os bits dos registros entre os candidatos que cabem no orçamento. Em seguida, seleciona o menor arquivo com preenchimento na grade de 400 mil a 750 mil blocos em passos de mil. Isso não garante o mínimo global do arquivo. Os limites são do dicionário serializado e não incluem o código do cliente ou a memória de execução.

Para prefix-1.bin use 431.000 blocos de 1.017 bytes. Para prefix-5.bin use 439.000 blocos de 953 bytes. A posição é (R mod blocos) × bytes por bloco. A tabela deve corresponder à versão do arquivo. As demais ordens continuam em ativas-demais.bin.

### DDD isolado

Execute o binário prefix com a opção `--ddd` para limitar a tabela de telefone aos dois dígitos do DDD e testar as cotas de 1 e 5 KiB. Mantém a seleção independente do prefixo do CEP. O histograma da saída mostra, por prefixo de dois dígitos, as contagens de CEPs preenchidos e de telefones, somando os dois campos. Cada número presente com DDD conhecido tem 27 bits de sufixo. Os escapes guardam os 34 bits completos.

Em dezembro de 2026, os arquivos ddd-1.bin e ddd-5.bin usam respectivamente 431.000 blocos de 1.017 bytes e 439.000 blocos de 983 bytes. Acompanhe cada arquivo com seu próprio dicionário. Ambos codificam o DDD 11 em três bits.

### Previsão do DDD pelo CEP

Execute `tmp/range-cep/prefix --predict` após recompilar prefix.cpp. A amostra inclui os dois campos telefônicos preenchidos das ativas de ordem 0001. Cada prefixo de CEP recebe o DDD mais frequente, com desempate pelo menor código. A medição usa a mesma competência para criar a tabela e codificar os registros. Ela estima a compressão nessa base, sem pretensão de prever o desempenho em outros meses.

O dicionário começa com 3 bits para o número de dígitos do CEP e 16 para a quantidade de faixas. Cada faixa guarda o primeiro prefixo e 7 bits de DDD. Use a última faixa iniciada até o prefixo consultado. CEP ausente produz previsão zero. Em seguida vêm as quatro tabelas Huffman da variante com prefixos. A última passa a codificar os oito dígitos locais do telefone. Para cada telefone presente, leia um bit de divergência. Se ligado, leia 7 bits de DDD real. Caso contrário, use o DDD previsto pelo CEP já decodificado. O escape do telefone local ocupa 27 bits.

| Dígitos de CEP | Acertos em 27.976.866 | Bits da tabela |
|---|---:|---:|
| 2 | 22.052.544 | 789 |
| 3 | 25.195.512 | 2.331 |
| 4 | 25.787.297 | 8.230 |
| 5 | 25.838.628 | 29.443 |

O simulador escolhe a divisão do orçamento com o menor custo de codificação nos registros e depois dimensiona os blocos. Os arquivos predict-1 e predict-5 precisam dos respectivos dicionários. As filiais continuam no arquivo ativas-demais.bin.

## Referência escolhida para os próximos experimentos

Use predict-1 para a ordem 0001 ativa (415.000 blocos de 1.007 bytes e dicionário de 1.024 bytes) e ativas-demais para as outras ordens (39.000 blocos de 1.024 bytes). A soma dos arquivos de dados é 457.841.000 bytes. Compare as alternativas mantendo a consulta em uma leitura e contabilizando todas as tabelas dentro do orçamento do cliente.

## Previsão de abertura por raiz e telefones em conjunto

Com os arquivos raw da mesma competência, execute na raiz com asserções habilitadas.

```sh
set -e
g++ -std=c++20 -O3 -march=native lab/range-cep/prefix.cpp -o tmp/range-cep/prefix
tmp/range-cep/prefix --combined >tmp/range-cep/combined.log
```

O modo combinado escreve combined-K.dict e combined-K.bin para cada limite K de 1 a 5 KiB. Cada dicionário é relido do disco e as entradas de cada bloco são decodificadas em memória e conferidas com os registros originais ao gravar. Os limites incluem as medianas, a previsão do DDD por CEP, as quatro tabelas Huffman e seus metadados. Não incluem código ou memória de trabalho do cliente. Não há requisição adicional quando o dicionário correspondente está no cliente.

O início do dicionário contém a quantidade G de grupos em 10 bits, a largura W em 4 bits e G medianas de 16 bits. O restante segue a variante predict. Para a raiz R, use o grupo piso(R / (100000000 / G)). O programa testa 50, 100, 200, 400, 500 e 1.000 grupos e larguras de 5 a 10 bits. Escolhe a mediana superior em dias desde 23/10/1891 em cada grupo e zero em grupos vazios. A primeira informação de cada registro é um código de W bits. Se todos os bits estiverem ligados, leia a data original de 16 bits. Nos demais casos some o código à mediana e subtraia 2^(W−1) − 1.

Após flags, CNAE e CEP, um único código informa a presença dos telefones. O valor 0 indica só o primeiro, 10 nenhum, 110 ambos e 111 só o segundo. Quando ambos existem, o segundo usa o DDD do primeiro como previsão, com o mesmo bit de divergência e escape de 7 bits. Nos outros casos a previsão vem do CEP. Por isso a tabela de CEP exclui o segundo telefone dos pares ao calcular o DDD mais comum. No log, hits conta só os acertos pelo CEP e missed conta todos os erros, inclusive divergências entre telefones.

Para cada orçamento, o algoritmo minimiza a soma dos bits dos registros entre os candidatos testados e depois procura o menor arquivo com preenchimento de 320 mil a 750 mil blocos em passos de mil. Isso não garante o mínimo global. A última linha blocks de cada orçamento indica blocos, bytes por bloco e tamanho total da ordem 0001. Para ler a raiz R, o intervalo começa em (R mod blocos) × bytes por bloco. As outras ordens continuam no arquivo ativas-demais.bin sem alterações.

### Filiais ativas com a tabela de 3 KiB já existente

Após gerar combined-3.dict, execute `tmp/range-cep/prefix --branches` com o binário recompilado. Essa opção abre o dicionário somente para leitura. Usa as demais ordens ativas do autocomplete e testa de 20.000 a 85.000 blocos em passos de 250. Cada variante é verificada por decodificação em memória contra os dados extraídos, inclusive raiz, ordem e indicador de filial.

| Arquivo | Data | Máscara XOR das flags | Blocos | Bytes por bloco |
|---|---|---:|---:|---:|
| branches-3.bin | Mediana da raiz | 0 | 39.000 | 1.002 |
| branches-3-direct-date.bin | 15 bits e escape | 0 | 37.000 | 1.004 |
| branches-3-flip.bin | 15 bits e escape | 32 | 30.500 | 1.002 |

Para M blocos, B = (R + 7919 × (O − 1)) mod M, com O em base 36. Leia o bloco de B × comprimento até (B + 1) × comprimento − 1. A estrutura é a da variante direta de filiais, com contagem de 8 bits, quociente da raiz de 12 bits e ordem curta de 5 bits com escape. O registro usa o codec combinado, com as duas adaptações da tabela. Na última variante, aplique XOR 32 às flags antes de codificar e após decodificar, inclusive no escape. Isso preserva o indicador real mesmo quando a ordem não determina o tipo de estabelecimento. A data direta segue a seção Datas com escape. Apenas 36.216 de 1.350.380 datas couberam na janela de 5 bits da ordem 0001.

### Dicionário treinado nas duas populações

Execute `tmp/range-cep/prefix --joint` após recompilar prefix.cpp e preparar os arquivos raw. O orçamento único de 3 KiB inclui as quatro tabelas Huffman, o mapa CEP/DDD e as medianas. Cada registro ativo contribui uma vez. As demais ordens usam XOR 32 nas flags antes da contagem e da codificação. Só a ordem 0001 usa medianas de abertura. O contador presence do log conjunto inclui também os bits das datas diretas das demais ordens.

Em dezembro de 2026, joint-3.dict ocupa 3.071 bytes. Use exclusivamente com joint-3.bin (359.000 blocos de 989 bytes) e joint-3-branches.bin (30.500 blocos de 982 bytes). Aplique o mesmo endereçamento e a mesma transformação das flags de branches-3-flip. O tamanho da ordem 0001 permaneceu igual após o preenchimento, mas a codificação mudou. O gerador compara a decodificação com os dados originais e confere a soma dos bits previstos antes do preenchimento.

## Ativas completas e demais situações cadastrais

Após extract e a geração de joint-3.dict, execute na raiz com asserções habilitadas.

```sh
g++ -std=c++20 -O3 -march=native lab/range-cep/status.cpp -o tmp/range-cep/status
tmp/range-cep/status >tmp/range-cep/status.log
```

Em dezembro de 2026, status.bin ocupa 409.987.500 bytes e usa o dicionário joint-3.dict de 3.071 bytes. Após validar os DVs, use R decimal e O em base 36.

- Ordem 0001. Leia 1.005 bytes em (R mod 370000) × 1005. Percorra as raízes em passos de 370000. O código de situação substitui o bit de presença.
- Outras ordens. Leia 1.017 bytes em 371850000 + ((R + 7919 × (O − 1)) mod 37500) × 1017. Após o contador de 8 bits, cada entrada tem quociente de 12 bits, ordem curta com escape e código de situação. Uma chave ausente indica inexistência.

Os códigos na ordem de leitura são 00 para inexistente, 01 para ativa, 10 para baixada, 1100 para nula, 1101 para suspensa e 1110 para inapta. Reserve 1111. Somente o código de ativa é seguido pelos campos da variante conjunta. As demais ordens ativas usam data direta e XOR 32. O gerador verifica os blocos em memória antes da gravação e interrompe a geração diante de situação desconhecida.

### Situação, motivo e data das inativas

Após recompilar status.cpp como acima, execute `tmp/range-cep/status --details`. A variante usa joint-3.dict para os dados das ativas e reasons.dict para identificar ausência, atividade e detalhes das inativas. A data de situação de 01/01/1901 continua tratada como ausente. O gerador compara os dados decodificados em memória antes de gravar os blocos.

Em dezembro de 2026, leia status-details.bin com 444.000 blocos de 966 bytes para ordem 0001 e 42.500 blocos de 1.016 bytes para demais ordens a partir do byte 428.904.000. Use as mesmas fórmulas da variante anterior com os novos números de blocos e comprimentos. O quociente das demais ordens continua com 12 bits.

A tabela adicional tem contagem em 10 bits. Cada entrada contém comprimento Huffman em 5 bits, situação × 100 + motivo em 10 bits e indicador de data embutida em 1 bit. Quando ligado, seguem 16 bits de data. Os valores 0 e 1 representam ausência e ativa. Ordene por comprimento e depois por posição original para atribuir códigos canônicos. Os 64 trios mais frequentes têm data embutida. Para as demais inativas, leia 13 bits. Valores abaixo de 8064 contam dias desde 15/11/2004. Para os demais, subtraia 8064, multiplique por 512 e adicione os 9 bits seguintes para obter a data original em dias desde 23/10/1891, com 65535 para ausência.

## Leitor JavaScript e redução das tabelas de dezembro de 2026

Execute na raiz com Node 26 e Bun 1.4.5. O estudo usa somente o objeto e as
duas tabelas identificados em [RETOMADA.md](RETOMADA.md).

```sh
sha256sum -c lab/range-cep/dezembro-2026.sha256
node lab/range-cep/simplify.mjs
bash lab/range-cep/reader-size.sh
```

O leitor percorreu os 486.500 blocos originais, conferiu o preenchimento com
zeros e contou 74.791.846 registros, 28.951.681 ativos e uma ordem alfanumérica.
Não houve comparação campo a campo com os arquivos da Receita. O leitor devolve
os campos numéricos internos. A consulta HTTP, os DVs e a formatação ficam fora
desta medição.

Para cada variante, o simulador recalcula o comprimento de cada registro e
redistribui os registros em uma grade de quantidades de blocos. Multiplica a
largura máxima arredondada para bytes pelo número de blocos de cada parte.
Descarta larguras acima de 1.024 bytes. Os objetos alternativos são projeções
para esta competência. As tabelas foram serializadas e lidas em memória.
O JS inclui o leitor minificado de 1.336 bytes, as duas tabelas em Base64 e
sua conversão para bytes. A coluna gzip usa nível 9. Todos os tamanhos em bytes.

| Centros de abertura | CNAEs frequentes | Objeto | Tabelas | JS | JS gzip |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 644 | 472.084.000 | 3.465 | 6.073 | 4.497 |
| 500 | 256 | 482.868.000 | 2.685 | 5.033 | 3.703 |
| 50 | 384 | 496.608.000 | 2.061 | 4.201 | 3.046 |
| 50 | 256 | 498.852.000 | 1.785 | 3.833 | 2.763 |
| 50 | 192 | 513.450.000 | 1.644 | 3.645 | 2.614 |
| 0 | 644 | 517.500.000 | 2.464 | 4.741 | 3.456 |

A variante de 50 centros conserva o sexto centro de cada grupo de dez.
A ordem 0001 usa a diferença em oito bits de −127 a 127, com 255 seguido
da data de 16 bits para qualquer exceção. O Huffman dos CNAEs inclui escape
seguido do valor original de 24 bits. As demais tabelas ficam iguais.
Com 256 CNAEs, a projeção usa 444.000 blocos de 1.022 bytes e 52.000
de 867 bytes, com quociente da raiz de 11 bits nas filiais. O endereço
continua determinístico e permite uma requisição por consulta.

Sem centros, todas as aberturas usam a data direta das filiais. Especializar
o leitor para esse caso economiza 86 bytes minificados no código isolado,
mas o objeto excede 512.000.000 bytes na grade testada. A variante de 50
centros e 256 CNAEs deixa 13.148.000 bytes no objeto e 309 bytes até 3 KiB
com gzip. Antes de publicar, é preciso gerar o objeto, validar a leitura de
todos os campos e medir o cliente completo.

## Páginas de 512 bytes com leitura de duas páginas

A simulação de dezembro usa 50 centros de abertura e compara dois limites
para a tabela de CNAEs. Os demais valores de CNAE usam o escape de 24 bits.
Todos os tamanhos de objeto abaixo são projeções em bytes.

| CNAEs | Blocos independentes | Páginas de 512 | Passos distintos por parte | Folga com páginas de 512 |
| ---: | ---: | ---: | ---: | ---: |
| 256 | 498.852.000 | 411.009.024 | 408.385.036 | 100.990.976 |
| 64 | 530.948.750 | 429.953.024 | 426.333.321 | 82.046.976 |

A busca usa de 330.000 a 900.000 grupos de raízes de 2.000 em 2.000 e de
30.000 a 100.000 grupos de filiais de 250 em 250. A grade mais ampla melhora
o resultado anterior de 64 CNAEs mesmo sem compartilhar espaço. Os passos
distintos minimizam o tamanho com páginas de 512 bytes ou mais, ainda com uma
leitura de 1.024 bytes. O ganho de 3.619.703 bytes com 64 CNAEs exigiria
passos de 548 e 523 bytes e outro leitor. O protótipo usa 512 para ambos.

### Endereçamento

Cada página começa com dois bytes little-endian que indicam quantos dos
510 bytes seguintes pertencem ao grupo anterior. O grupo atual começa depois
desses bytes e pode continuar na página seguinte, pulando o cabeçalho dela.
O gerador arredonda cada grupo ao byte e rejeita qualquer configuração em
que o deslocamento mais o tamanho do grupo exceda 1.020 bytes. Cada parte
termina com uma página extra, incluída nos totais, para completar a última
leitura. O cliente remove o segundo cabeçalho no próprio corpo da resposta
e avança pelo deslocamento. A contagem de registros determina o fim do grupo.

| CNAEs | Grupos de raízes N | Grupos de filiais M | Início das filiais | Máximo usado nas duas páginas, raízes / filiais |
| ---: | ---: | ---: | ---: | ---: |
| 256 | 742.000 | 60.750 | 379.904.512 | 980 / 960 |
| 64 | 776.000 | 63.750 | 397.312.512 | 1.003 / 1.012 |

Para ordem 0001, o início é `512 * (raiz % N)`. Para as demais ordens,
some ao início das filiais `512 * ((raiz + 7919 * (ordem - 1)) % M)`,
com ordem em base 36. O quociente da raiz ocupa 11 bits nas filiais.
Leia até início + 1.023, inclusive. A folga total do objeto não garante
que uma nova competência caiba nos mesmos grupos. Reavalie os máximos e
versione os parâmetros junto com o objeto.

### Reprodução

Na raiz, com as entradas de dezembro, Node, Bun e GCC em Linux little-endian,
execute com as asserções habilitadas. Os arquivos auxiliares ficam em tmp.

```sh
set -e
sha256sum -c lab/range-cep/dezembro-2026.sha256
node lab/range-cep/simplify.mjs --partition
g++ -O3 -march=native -std=c++20 lab/range-cep/partition.cpp -o tmp/range-cep/partition
for n in 64 256; do
  tmp/range-cep/partition "$n"
  node lab/range-cep/verify-pages.mjs
done
bun build lab/range-cep/pages.mjs --minify | wc -c
```

O teste grava bytes sintéticos com os comprimentos calculados dos grupos,
depois confere cada grupo usando apenas a janela de duas páginas. O módulo
de extração ocupa 149 bytes minificado isoladamente. Os números de JS da
seção anterior ainda não incluem esse módulo. Faltam gerar o objeto com os
campos reais, comparar os registros e medir o cliente HTTP completo.
