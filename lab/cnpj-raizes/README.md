# Índice de raízes e ordens — dezembro de 2026

Ver a [evolução até o C032, a reprodução e o benchmark](../../docs/evolucao-cnpj-binario.md).
Na raiz do projeto, execute `bun lab/cnpj-raizes/indice.ts` para gerar e validar `tmp/cnpjs-raizes.bin` a partir de `data/cnpjs.bin`. Execute `bun lab/cnpj-raizes/benchmark.ts` para medir a busca. O original permanece intacto.

Entre 74.791.845 estabelecimentos há 71.476.473 raízes, todas com ordem 0001. Há 1.429.573 raízes com várias ordens, com até 9.999 estabelecimentos por raiz. A ordem 0001 não determina a condição de matriz. Esse indicador permanece no conteúdo do registro.

## Layout em big-endian

- 13.281.488 bytes para 97.657 blocos de 1.024 raízes e um sentinela. Cada bloco tem dois contadores cumulativos de 32 bits (0001 e outras ordens antes do bloco) e 32 palavras de 32 bits. O bit menos significativo de cada palavra representa sua primeira raiz.
- 9.946.116 bytes para 3.315.372 chaves ordenadas de 24 bits. Cada chave é (raiz módulo 1024) × 10000 + ordem. O bloco fornece o prefixo da raiz.
- 1.121.877.675 bytes para os 15 bytes restantes de cada registro, na sequência original. Os dicionários externos são os mesmos do formato de 20 bytes.

A função `abrir(bytes).buscar(chave)` recebe os 12 dígitos numéricos sem DV como inteiro. A divisão da raiz por 1024 seleciona o bloco. A busca binária local conta as ordens extras anteriores à chave e testa a presença das ordens diferentes de 0001. Para 0001 a presença vem do bitmap. Somar a quantidade de ordens 0001 anteriores à chave produz o índice original. Ausências retornam -1. O conteúdo começa em `inicio + indice * 15`. A leitura exige o índice e o conteúdo. A busca antiga com passo de 20 bytes não lê este formato.

## Verificação

Todas as posições e os 15 bytes de cada registro foram comparados com o original. Também foram testadas ausências imediatamente antes de cada chave precedida por uma lacuna. O arquivo totaliza 1.145.105.279 bytes.

Com semente 202612 e 10.000 buscas de aquecimento, 100.000 consultas existentes levaram 37,982379 ms (0,380 µs por posição). Limite de referência de 90,663413 ms. A medição exclui validação de DV, decodificação e inicialização. Não mede acesso remoto ou cache frio.

## Versão com dicionários de 102 bits

Execute na raiz do projeto com os arquivos da mesma competência.

```sh
bun lab/cnpj-raizes/compacto.ts gerar
bun lab/cnpj-raizes/compacto.ts validar
bun lab/cnpj-raizes/compacto.ts buscar 000000000001
```

A geração lê o arquivo experimental de raízes e cria `tmp/cnpjs-compacto.bin`. A validação usa o binário de 20 bytes como referência. A consulta recebe os 12 dígitos de raiz e ordem, sem DV. O leitor usa também [os códigos de CNAE, natureza jurídica e DDD](../../lib/cnpjs/dicionarios.json).

| Seção | Bytes em dezembro de 2026 |
|---|---:|
| Índice de raízes e ordens | 23.227.604 |
| Assinatura C102 e quatro comprimentos em bytes (uint32 big-endian) | 20 |
| CEP (21 bits de índice) | 5.057.828 |
| CNAE, natureza e indicadores (17 bits de índice) | 498.500 |
| Abertura (15 bits de índice) | 50.590 |
| Situação cadastral, data (15 bits de índice) | 43.826 |
| Dados de 102 bits por estabelecimento | 953.596.024 |
| **Binário** | **982.474.392** |
| JSON externo | 12.929 |
| **Total** | **982.487.321** |

Os registros mantêm a mesma ordem. Cada um ocupa 12 bytes na seção principal. A primeira palavra contém o índice de CEP e os 11 bits inferiores do grupo cadastral. A segunda contém os dois índices de datas e os dois bits superiores do telefone. A terceira contém os 32 bits restantes do telefone. A seção final armazena os seis bits superiores de cada índice de grupo, do bit menos significativo ao mais significativo, em grupos de quatro índices por três bytes. O último byte é preenchido com zeros quando necessário.

O dicionário de grupos usa 124.625 das 131.072 posições. Cada geração reconstrói as tabelas e aborta se exceder a largura de qualquer índice. O tamanho abaixo de 1 GB vale para esta competência. O teste de equivalência cobre os dados já representados pelo arquivo de 20 bytes.

## Benchmark do formato C102

Execute `bun lab/cnpj-raizes/benchmark-compacto.ts posicao` e `bun lab/cnpj-raizes/benchmark-compacto.ts completa` na raiz do projeto. Bun 1.4.5, semente 202612, 100.000 chaves existentes e 10.000 consultas de aquecimento. Antes da medição, o teste percorre as páginas do compacto. Cada execução para ao ultrapassar os 37,982379 ms da referência de raízes. A posição retornada é conferida em cada consulta.

| Modo | Consultas concluídas | Tempo total (ms) | Média (µs) | Consultas/s |
|---|---:|---:|---:|---:|
| Posição | 95.290 | 37,982596 | 0,399 | 2.508.781 |
| Posição e campos decodificados | 15.786 | 37,982880 | 2,406 | 415.608 |

Ambas atingiram o limite sem divergências de posição. A consulta completa inclui a criação do objeto, sem validação dos dígitos verificadores, serialização ou rede. As médias são dos prefixos concluídos. As referências históricas mediram apenas a posição, com médias de 0,907 µs (5 bytes), 1,077 µs (20 bytes) e 0,380 µs (raízes). A primeira referência usou outra amostra aleatória e cronometrou o lote inteiro. Os formatos de raízes e C102 usam a mesma função de busca.

## H008 — formato padrão

O gerador, o leitor e os testes Huffman usam oito registros por bloco quando o tamanho é omitido. O arquivo é `tmp/cnpjs-huffman-8.bin` e ocupa 702.315.918 bytes incluindo o JSON externo. Compile o gerador pelo comando da seção seguinte.

```sh
tmp/estrategias gerar
bun lab/cnpj-raizes/huffman.ts validar
bun lab/cnpj-raizes/huffman.ts buscar 000000000001
bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman
```

## H032 — Huffman combinado em blocos de 32

Na raiz, com o C102 de dezembro de 2026 e o JSON de códigos correspondentes, execute:

```sh
g++ -std=c++17 -O3 -Wall lab/cnpj-raizes/estrategias.cpp -lzstd -o tmp/estrategias
tmp/estrategias gerar 32
bun lab/cnpj-raizes/huffman.ts validar 32
bun lab/cnpj-raizes/verificar-huffman.ts 32
bun lab/cnpj-raizes/huffman.ts buscar 000000000001 32
bun lab/cnpj-raizes/benchmark-compacto.ts posicao huffman 32
bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman 32
```

O arquivo gerado em `tmp/cnpjs-huffman.bin` tem 662.192.544 bytes. O JSON de 12.929 bytes eleva o total para 662.205.473. O prefixo reproduz o índice e os quatro dicionários do C102 com assinatura H032. Seguem os comprimentos dos códigos canônicos de grupo, CEP, diferença de abertura e situação, a previsão de DDD por prefixo de quatro dígitos e 2.337.246 offsets absolutos de 32 bits big-endian. Cada bloco começa em um byte e contém até 32 registros em ordem, com bits mais significativos primeiro.

O primeiro registro tem abertura absoluta de 16 bits. Os demais usam diferenças módulo 65.536. A situação usa um símbolo extra para copiar a abertura. Seguem grupo, CEP, presença de telefone e, se presente, divergência de DDD, eventual índice real de DDD em sete bits e componente local em 28 bits. A posição é localizada pelo índice de raízes. A leitura completa decodifica desde o início do bloco até o alvo.

A validação comparou todas as posições e os 15 bytes cadastrais de 74.791.845 registros com o original. A verificação adicional comparou 10.128 consultas completas com C102 e testou duas ausências.

| Modo | Concluídas | Total em ms | Média em µs | Consultas/s |
|---|---:|---:|---:|---:|
| Posição | 100.000 | 36,562237 | 0,366 | 2.735.062 |
| Completa | 6.331 | 37,982628 | 5,999 | 166.681 |

Mesma metodologia do C102, com limite de 37,982379 ms. A consulta completa atingiu o limite. A medição exclui montagem das tabelas, inicialização, validação de DV, serialização e rede. Uma execução por modo, com cache aquecido.

## Comparação de blocos Huffman em dezembro de 2026

O tamanho vem da assinatura H004, H008, H016, H032 ou H064. O padrão é H008. A variante H032 mantém o nome de arquivo sem sufixo. Os demais usam o sufixo numérico, por exemplo `tmp/cnpjs-huffman-8.bin`. Cada variante recalcula as frequências das diferenças de abertura porque a primeira data de cada bloco é absoluta.

| Registros | MB com JSON | µs nas mesmas 2.000 | µs até o limite | Consultas/s até o limite | Consultas concluídas (mín.–máx.) |
|---:|---:|---:|---:|---:|---:|
| 4 | 755,795 | 2,802 | 3,114 | 321.088 | 8.895–13.274 |
| 8 | 702,316 | 3,282 | 3,298 | 303.245 | 11.335–11.772 |
| 16 | 675,577 | 4,269 | 4,204 | 237.855 | 9.000–9.078 |
| 32 | 662,205 | 6,068 | 6,006 | 166.492 | 5.922–6.399 |
| 64 | 655,521 | 9,523 | 9,300 | 107.527 | 4.015–4.095 |

Medianas das médias por rodada, Bun 1.4.5. A [série completa](blocos.jsonl) contém cinco rodadas no mesmo processo por variante. A consulta inclui localização e decodificação do cadastro. Foi usado o mesmo conjunto de chaves existentes, com semente 202612, páginas aquecidas e 10 mil consultas de aquecimento antes da série. As primeiras 2.000 chaves também fazem parte do aquecimento. Todas as rodadas pararam ao passar de 37,982379 ms, com verificação da posição de cada resultado. O teste exclui leitura a frio, preparação das tabelas, DV, JSON e rede. A verificação independente contra C102 conferiu, por variante, 10.128 resultados completos e duas ausências. A validação integral anterior se refere ao H032.

Para reproduzir, compile o gerador como na seção H032. Execute a geração e a verificação antes de medir, sem outras cargas concorrentes.

```sh
for n in 4 8 16 32 64; do
  tmp/estrategias gerar "$n" && bun lab/cnpj-raizes/verificar-huffman.ts "$n" || exit 1
done
for n in 16 64 4 32 8; do
  bun lab/cnpj-raizes/benchmark-compacto.ts completa huffman "$n" 5
done
bun lab/cnpj-raizes/huffman.ts buscar 000000000001 8
```
