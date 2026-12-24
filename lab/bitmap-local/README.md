# Bitmaps locais de dezembro de 2026

Cada arquivo de entrada tem 12.500.000 bytes. Só a ordem 0001 está representada. O filtro de ativos considera situação 02. Tamanhos exatos em bytes, com validação por descompressão e comparação integral.

| Método | Todos | Ativos |
|---|---:|---:|
| gzip -9 -n | 1.021.450 | 7.763.376 |
| zstd -19 | 834.223 | 7.672.991 |
| xz -9 | 801.092 | 7.625.400 |
| brotli -q 11 | 796.994 | 7.539.096 |
| Zstd -9 em blocos de 64 KiB | 1.068.732 | 7.748.054 |
| Codificação por intervalo em blocos de 64 KiB | 1.001.036 | 7.379.453 |

Os dois formatos em blocos incluem quatro bytes de tamanho original, deslocamentos de 32 bits relativos ao início dos dados e um deslocamento final. A máquina de teste usa little-endian. O modelo experimental estima a probabilidade do próximo bit pelos bits anteriores nas distâncias 1, 8, 16, 91, 99 e 107. Os padrões foram escolhidos na própria amostra. O resultado não é um limite teórico. A implementação serve para experimentos com arquivos locais confiáveis.

## Acesso aleatório

128 posições de byte aleatórias por arquivo, semente 42, sem cache de blocos decodificados. Mediana e p95 em microssegundos. O arquivo comprimido já estava em memória. O tempo inclui localização, descompressão do bloco e leitura do byte. A validação de cada bloco ocorre fora do cronômetro. Não inclui inicialização do CLI, disco ou rede.

| Método | Todos p50 / p95 | Ativos p50 / p95 |
|---|---:|---:|
| Zstd 64 KiB | 36 / 79 | 49 / 94 |
| Intervalo 64 KiB | 7.913 / 8.256 | 9.841 / 10.974 |

Zstd com blocos de 4 KiB no índice de ativos ocupou 7.907.699 bytes e levou 5,1 / 7,8 µs. A variante experimental de 4 KiB atingiu o limite de 2,9 s antes de concluir a verificação. Uma variante anterior com mistura adaptativa atingiu o limite de 9 s após verificar os ativos e a etapa Zstd para todos. Os resultados incompletos ficaram fora das comparações.

## Reprodução

Execute na raiz do projeto. O programa cria os arquivos auxiliares ao lado das cópias. Para testar blocos de 4 KiB ajuste a constante block e use 4096 na consulta em um diretório separado. Compile com as asserções habilitadas.

```sh
work=$(mktemp -d)
g++ -O3 -march=native -std=c++17 lab/bitmap-local/compact.cpp -lzstd -o "$work/compact"
cp data/exports/cnpj-2026-12/*.bitmap "$work/"
cd "$work"
for f in *.bitmap; do
  gzip -9cn "$f" > "$f.gz"
  zstd -q -19c "$f" > "$f.zst"
  xz -9c "$f" > "$f.xz"
  brotli -q 11 -c "$f" > "$f.br"
  ./compact "$f"
  ./compact query 65536 "$f" "$f.blocks"
  ./compact query 65536 "$f" "$f.range"
done
```

## Ordens 0002 a 9999

Medições de dezembro de 2026 em bytes. Cada célula mostra o arquivo completo e o de ativos, nessa ordem. A comparação após descompressão foi integral, incluindo o diretório de deslocamentos.

| Compressor | Arquivo original | Diferenças | Sequências |
|---|---:|---:|---:|
| Sem compressão | 10.346.120 / 4.451.141 | 6.221.020 / 2.538.208 | 4.556.303 / 2.135.438 |
| gzip -9 | 7.545.417 / 3.385.296 | 2.788.216 / 1.453.511 | 1.772.991 / 1.037.020 |
| Zstd -19 | 3.555.798 / 1.980.622 | 2.248.287 / 1.220.954 | 1.739.580 / 998.473 |
| XZ -9 | 2.822.140 / 1.474.592 | 2.226.420 / 1.196.048 | 1.649.092 / 917.264 |
| Brotli -q 11 | 3.155.913 / 1.703.928 | 2.235.893 / 1.211.643 | 1.616.085 / 902.122 |
| Codificação por intervalo | — | — | 1.571.141 / 875.976 |

O programa experimental usa diferenças entre chaves numéricas sucessivas em .delta. Em .runs, separa diferenças entre raízes, ordens iniciais e comprimentos de sequências consecutivas. Em .packed, aplica codificação por intervalo adaptativa às sequências. Os formatos são para distribuição com reconstrução do índice local antes da consulta. O protótipo assume arquivos confiáveis e máquina little-endian.

```sh
work=$(mktemp -d)
g++ -std=c++17 -O3 lab/bitmap-local/filiais.cpp -o "$work/pack"
cp data/exports/cnpj-2026-12/filiais*.bin "$work/"
cd "$work"
./pack *.bin
for f in *.bin *.delta *.runs; do
  gzip -9nc "$f" > "$f.gz"
  zstd -q -19c "$f" > "$f.zst"
  xz -9c "$f" > "$f.xz"
  brotli -q 11 -c "$f" > "$f.br"
done
```

## Bitmap completo e ativos em conjunto

Dezembro de 2026, ordem 0001. O bitmap completo tem 71.476.473 bits ligados. Todos os 27.601.301 ativos estão nesse conjunto. Um bit por posição existente ocupa 8.934.560 bytes, com sete bits de preenchimento no final. Os dois fluxos juntos passam de 25.000.000 para 21.434.560 bytes antes da compressão.

| Representação | Brotli 11 | XZ 9 | Zstd 19 |
|---|---:|---:|---:|
| Separados | 8.336.090 | 8.426.492 | 8.507.214 |
| Concatenados | 8.320.147 | 8.406.412 | 8.552.697 |
| Completo seguido de XOR | 8.379.659 | 8.439.940 | 8.749.645 |
| Cinco estados ternários por byte | 8.434.500 | 8.602.568 | 8.733.222 |
| Completo e máscara compactada, com cabeçalho | 8.123.366 | 8.214.456 | 8.312.080 |

Em bytes. A última linha soma o tamanho de dois fluxos comprimidos individualmente e quatro bytes para indicar o tamanho do primeiro, em little-endian. Os fluxos experimentais usam Brotli para o completo e codificação por intervalo para a atividade, sem blocos. O controle independente soma 8.173.374 bytes, sem cabeçalho. Ignorar posições inexistentes durante a codificação reduz o pacote para 8.004.828 bytes com cabeçalho. Todos os métodos foram verificados sem perda. A máscara depende do bitmap completo da mesma competência. Para consulta direta sem expansão, é necessário saber quantos bits ligados antecedem a posição desejada.

Para reproduzir, compile par.cpp com g++ -O3 -std=c++17 e execute em uma pasta contendo o arquivo junto, gerado por concatenação de cnpj.bitmap e cnpj-ativas.bitmap nessa ordem. Sem parâmetros gera mask e ternary. Com control ou conditional gera o fluxo experimental respectivo e confere a reconstrução. Para o teste XOR, concatene o bitmap completo com o resultado do XOR dos dois bitmaps. Use os comandos de compressão da primeira seção.

## Filiais como subconjunto em dezembro de 2026

As 1.350.379 ordens ativas estão entre os 3.315.372 registros do arquivo completo. A máscara usa 414.422 bytes, um bit por registro na ordem do arquivo completo, do menos para o mais significativo em cada byte. O diretório não recebe bits. O último byte tem quatro bits de preenchimento. O teste reconstruiu o índice ativo com todos os deslocamentos e confirmou a igualdade byte a byte.

| Estratégia | Completo | Atividade | Cabeçalho | Total em bytes |
|---|---:|---:|---:|---:|
| Sequências com Brotli separados | 1.616.085 | 902.122 | 0 | 2.518.207 |
| Sequências com Brotli e máscara Brotli | 1.616.085 | 317.263 | 4 | 1.933.352 |
| Experimental separado | 1.571.141 | 875.976 | 0 | 2.447.117 |
| Experimental com máscara | 1.571.141 | 276.755 | 4 | 1.847.900 |
| Experimental com máscara e contexto 0001 | 1.571.141 | 204.826 | 4 | 1.775.971 |

O pacote Brotli começa pelo tamanho do primeiro fluxo em quatro bytes little-endian. Seguem o índice completo em sequências comprimidas e a máscara comprimida. A máscara sozinha também foi testada com XZ (319.444 bytes), Zstd (328.554) e gzip (336.130). As duas últimas linhas somam os fluxos testados com o mesmo cabeçalho previsto. O modelo usa o tamanho do grupo por raiz, posição, continuidade e histórico de atividade. O último inclui como contexto o bit da ordem 0001 da mesma raiz. Esse bit não determina a atividade das demais ordens. O custo de baixar esse bitmap está excluído.

Para reproduzir, use o diretório de trabalho da seção de filiais, com as duas entradas, os arquivos .runs e .runs.br. Execute filiais-par.py com Python 3. Compile filiais-mask.cpp com g++ -std=c++17 -O3 e execute o binário no mesmo diretório passando o caminho do cnpj-ativas.bitmap da mesma competência. Os modelos experimentais decodificam a máscara e comparam todos os bytes. Para distribuir ambos os índices com Brotli, o download combinado com os dois bitmaps da ordem 0001 soma 10.056.718 bytes. A máscara exige o índice completo correspondente, portanto o arquivo de ativos separado continua menor para quem só precisa das ativas.

## Índice HTTP em arquivo único — dezembro de 2026

Na raiz, execute `bun lab/bitmap-local/indices.ts` com os dois pares de índices em
`data/exports/cnpj-2026-12`, ou passe o diretório como primeiro argumento.
O ensaio monta os índices em memória, confere a codificação de cada registro e
testa consultas nos bundles minificados com respostas HTTP simuladas. A amostra
percorre um prefixo a cada 97, incluindo a ordem 0001, os extremos de cada grupo
não vazio e duas chaves de controle. O script reaproveita trechos do cliente de
produção e precisa ser revisto quando a estrutura de `lib/offline/exists.ts` mudar.

Bun 1.4.5, minificação para navegador e gzip nível 9. Tamanhos em bytes.
O total por base inclui os 12.500.000 bytes do bitmap.

| Variante | JS | gzip | Todos | Ativos |
| --- | ---: | ---: | ---: | ---: |
| Atual, dois arquivos | 994 | 638 | 22.846.120 | 16.951.141 |
| Único, 24 bits | 940 | 601 | 22.846.120 | 16.951.141 |
| Único, 32 bits | 900 | 567 | 26.161.492 | 18.301.520 |
| Único, blocos fixos | 860 | 566 | 33.459.360 | 22.979.680 |

Bytes de resposta para uma consulta de filial existente, com peso igual para
cada uma das 3.315.372 filiais ou 1.350.379 filiais ativas. Exclui cabeçalhos,
cache e latência. A ordem 0001 continua usando uma requisição de um byte.

| Variante | Requisições | Média todos | Máximo todos | Média ativos | Máximo ativos |
| --- | ---: | ---: | ---: | ---: | ---: |
| Atual ou único de 24 bits | 2 | 990 | 30.224 | 926 | 22.523 |
| Único de 32 bits | 2 | 1.317 | 40.296 | 1.232 | 30.028 |
| Blocos fixos | 1 | 640 | 640 | 320 | 320 |

As variantes de 24 e 32 bits usam deslocamentos absolutos após o bitmap.
Um grupo vazio encerra a consulta após oito bytes. Com 32 bits, o cliente usa
`Uint32Array.includes` em vez de reconstruir cada valor de três bytes.

Nos blocos fixos, a chave numérica de 12 dígitos dividida por 32.749 fornece
o bloco pelo resto e o valor armazenado pelo quociente inteiro. A combinação
identifica a chave sem colisões. Cada posição guarda um inteiro de 32 bits
little-endian ou 0xffffffff quando livre. A maior ocupação foi 147 de 160
posições na base completa e 69 de 80 na ativa. O protótipo reconhece a base
ativa pelo sufixo `-ativas.idx`. Uma base futura pode exceder a capacidade.
O gerador deve recusar esse caso e uma mudança de capacidade exige versionar
o formato e o cliente juntos.

Para reduzir o JS sem aumentar o tráfego ou o armazenamento, a opção de 24 bits
é a mais simples de migrar. Para reduzir viagens à rede, vale testar os blocos
fixos com tráfego real. Todas as variantes novas exigem URLs próprias. O pacote
offline CNPJBR01 continua usando os pares originais.
