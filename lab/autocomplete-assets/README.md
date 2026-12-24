# Autocomplete em 20 mil assets estáticos

## Decisão para os dados de dezembro de 2026

Usar `delta-lib12`. Um GET de um arquivo GZIP completo, com bitmap, campos em colunas e diferenças entre datas, obteve **36,36 KiB** de média. O client minificado com tabelas de códigos ocupa **4.992 B** ou **2.871 B** em GZIP. O JS pode ser incorporado à aplicação que faz a consulta. Os 20 mil arquivos de dados ocupam todas as vagas da versão gratuita. O cálculo pressupõe que nenhum outro arquivo público seja publicado na mesma versão.

A [documentação de cobrança](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) classifica requisições diretas a assets estáticos como gratuitas e ilimitadas. O [limite do Free](https://developers.cloudflare.com/workers/platform/limits/) é de 20 mil assets e 25 MiB por arquivo. A proposta usa somente assets, sem `run_worker_first`, R2, função intermediária, segunda consulta ou HTTP Range. Servir os bytes como binário opaco. O próprio client chama `DecompressionStream("gzip")`, portanto o corpo recebido pelo JS deve conservar a camada GZIP gravada pelo gerador.

Este é um experimento local. Não houve publicação na Cloudflare. Antes de implantar, garantir que a URL identifique a versão esperada dos dados e dos dicionários. Uma atualização que reordene códigos pode fazer um JS antigo interpretar dados novos incorretamente. Preservar os índices existentes nas atualizações ou versionar o conjunto de forma explícita. A versão do experimento não valida essa correspondência.

## Resultados

A varredura leu os 256 arquivos originais e distribuiu 28.951.681 registros em 20 mil destinos com 1.340 a 1.551 registros por arquivo. Uma amostra determinística selecionou um destino por grupo de 100 arquivos consecutivos, usando a semente 202612. Foram compactados **200 arquivos completos, 289.352 registros**. A média dá peso igual a cada arquivo. O total projetado é a média em bytes vezes 20 mil. Todos os percentis usam a ordem mais próxima por excesso.

| Formato com libdeflate 12 | Média KiB | P95 KiB | Máx. KiB | Total estimado MiB | JS GZIP B | Consulta local p50 / p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Cabeçalho de 12 B | 51,19 | 52,63 | 53,30 | 999,87 | 2.742 | 0,738 / 2,404 |
| Cabeçalho de 7 B | 46,89 | 48,11 | 48,96 | 915,88 | 2.811 | 0,749 / 2,174 |
| Bitmap e campos de 5 B | 44,57 | 45,86 | 46,56 | 870,52 | 2.892 | 0,726 / 1,965 |
| Bitmap, prefixo e colunas | 36,88 | 37,95 | 38,39 | 720,29 | 2.850 | 0,632 / 2,236 |
| Colunas e diferenças sem tabelas de natureza e CNAE | 38,17 | 39,27 | 39,89 | 745,56 | 1.317 | 0,648 / 2,213 |
| **Colunas e diferenças com tabelas** | **36,36** | **37,45** | **37,87** | **710,24** | **2.871** | **0,627 / 2,172** |

O teste anterior usou 288.162 registros em outra distribuição e mediu 55,24 KiB com 12 B e zlib nível 9. Refeita a medição com o mesmo compressor e a nova amostra ordenada, foram 52,84 KiB com 12 B, 49,02 KiB com 7 B, 46,94 KiB com bitmap e 40,55 KiB com colunas e diferenças. A redução de 34,17% frente à média histórica inclui a troca de amostra, ordem e compressor. A redução controlada é de **28,97%** frente aos 12 B com libdeflate 12.

O client com tabelas compactadas adiciona 1.554 B ao JS GZIP comparado com os códigos diretos. Economiza 1.852 B por arquivo em média. A soma do JS GZIP e uma consulta cai de 40.406 B para 40.108 B. Sem compressão HTTP do JS, a economia se paga na segunda consulta. Os códigos concatenados sem diferenças elevaram o JS GZIP a 4.866 B.

A medição local usou Node 26.15.1, entradas em memória, dez chamadas de aquecimento e 600 consultas por variante com ordem intercalada, alternando início, meio e fim do arquivo. Inclui criação da Response, descompressão e busca. Exclui rede, importação do JS, leitura do disco e tempo de inicialização da aplicação. As diferenças de décimos de milissegundo variam com a carga da máquina. O bitmap simples obteve o menor p95 local. O critério para o formato escolhido foi reduzir a transferência preservando uma única chamada e tempo de busca baixo. Latência de ponta a ponta e cache na CDN não foram medidos.

## Formatos e verificações

- Para a raiz numérica e ordem de quatro caracteres em base 36, o arquivo é `(raiz + 7919 × (ordem − 1)) mod 20000`. A chave é o quociente inteiro `raiz div 20000`. Para uma ordem conhecida, o arquivo recupera o resto da divisão. Os DVs foram conferidos na base inteira, sem divergências. O JS rejeita DV incorreto antes do GET.
- No formato de 7 B, 13 bits guardam a chave e um bit sinaliza ordem diferente de 0001. Essas ordens usam 3 B extras. Tanto esse formato quanto o bitmap simples usam datas de 15 bits desde 1950 com exceções fora do intervalo. A base tem 773 registros anteriores a 1950, sete na amostra.
- O bitmap representa exclusivamente a ordem 0001. Dois contadores de 16 bits precedem 625 B de bitmap. A posição de cada registro presente é o número de bits ligados antes dele. Outras ordens usam chaves exatas de 5 B com quociente e ordem, sem confundir ordem com o indicador matriz/filial. O leitor compara ambos.
- Na versão escolhida há seis colunas de um byte para os dados fixos. Duas armazenam diferenças de dias módulo 65.536. A primeira data usa a época 23/10/1891 e 65.535 representa nulo antes da transformação. Isso elimina o mapa de datas raras e guarda o intervalo completo em duas colunas. Uma coluna guarda porte, matriz/filial, Simples, MEI e presença de prefixo. Uma guarda natureza e duas guardam CNAE. As tabelas no JS usam diferenças entre códigos ordenados em grupos de 5 bits com continuação.
- Cinco colunas de comprimentos precedem os conteúdos UTF-8 de razão social, fantasia, CEP, número e complemento, agrupados por campo. Zero significa nulo. Os demais comprimentos são bytes mais um. A maior string observada tinha 156 B. Quando o prefixo da razão social coincide exatamente com a raiz formatada e um espaço, o leitor o reconstrói. Isso ocorreu em 11.550.241 registros na base completa.
- [Resultados por variante](results.csv) incluem o CEP binário, que aumentou a média em 1.234 B frente às mesmas colunas com CEP textual, e Brotli 6 e 9 com diferenças, que ficaram em 37,75 e 37,69 KiB. O limite de 6,3 s da referência anterior interrompeu Brotli 11 em 31 arquivos e 45.073 registros. A média parcial de 34,87 KiB não entrou na decisão. O limite vale por teste de desempenho. Preparação dos dados e auditoria funcional são etapas separadas.
- Cada saída foi descomprimida e comparada nos 13 campos, incluindo o CNPJ reconstruído, inclusive os 31 arquivos parciais. A auditoria também confere quantidade, duplicidade e consumo integral dos bytes. O client minificado foi testado separadamente com entradas presentes, ausentes, formatadas, com 12 dígitos, ordens diferentes de 0001, datas antigas e DVs errados, contando as chamadas. O teste usa um fetch local simulado.

## Reprodução na raiz do projeto

Requer g++, OpenMP, yyjson 0.13, libdeflate 1.26, GNU timeout, Node 26 e Bun 1.4.5. Manter as asserções C++ habilitadas. O diretório de trabalho deve ser exclusivo para o experimento. Arquivos intermediários incluem dados cadastrais e devem ficar em tmp.

```bash
lab="$PWD/lab/autocomplete-assets"
work=$(mktemp -d "$PWD/tmp/autocomplete-assets.XXXXXX")
g++ -O3 -std=c++17 -fopenmp "$lab/sample.cpp" -ldeflate -lyyjson -o "$work/sample"
g++ -O3 -std=c++17 "$lab/repack.cpp" -ldeflate -o "$work/repack"
"$work/sample" data/exports/autocomplete-2026-12 "$work"
cd "$work"
base=(12-gzip 7-gzip bitmap-gzip prefix-gzip columns-gzip inline-gzip split-gzip splitdelta-gzip delta-gzip cep-gzip)
br=(columns-6 columns-9 split-6 delta-6 delta-9 delta-11)
final=(12-lib12 7-lib12 bitmap-lib12 columns-lib12 delta-lib12 splitdelta-lib12)
bash "$lab/run.sh" "${base[@]}" "${br[@]}" delta-lib9 "${final[@]}"
node "$lab/verify.mjs" "${base[@]}" "${br[@]}" delta-lib9 "${final[@]}"
node "$lab/summary.mjs" >results.csv
bun "$lab/bundle.mjs" "${final[@]}" delta-lib12-raw
CHECK=1 node "$lab/check-client.mjs" "${final[@]}" delta-lib12-raw
timeout -s KILL 6.3s node "$lab/check-client.mjs" "${final[@]}" >latency.log 2>progress.log
```

O sufixo gzip usa zlib 9, o numérico indica o nível Brotli e libN usa libdeflate N em GZIP. A etapa de recompressão decodifica os GZIP de referência e compara byte a byte os dados descomprimidos antes e depois. Os tempos dessas etapas envolvem trabalhos diferentes e não são comparáveis como tempos totais de geração.
