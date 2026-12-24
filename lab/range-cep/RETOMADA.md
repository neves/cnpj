# Retomada em 24/12/2026

A versão mais recente está em [Páginas compartilhadas](PAGINAS.md). Este documento descreve a referência anterior usada para gerar e validar o novo objeto.

A competência de referência é dezembro de 2026. O último experimento local, `status --details`, reúne 74.791.846 estabelecimentos em um objeto. Nenhum arquivo foi publicado. O cliente JavaScript e a integração HTTP ainda precisam ser implementados. A [descrição do formato](README.md#situação-motivo-e-data-das-inativas) e o [gerador](status.cpp) são as referências para o próximo passo.

## O que foi validado

O gerador decodificou cada bloco em memória e conferiu os registros durante a gravação. Os 28.951.681 ativos incluem abertura, natureza, flags, CNAE, CEP e até dois telefones normalizados do autocomplete. Os 45.840.165 restantes incluem situação, motivo e data da situação. Não há nomes nem outros textos. A data de situação 01/01/1901 vira ausente. Datas de abertura antigas são preservadas. A ordem 0001 não identifica necessariamente a matriz.

| Variante | Objeto em bytes | Tabelas do cliente em bytes |
|---|---:|---:|
| Ativos com dicionário conjunto, soma das duas partes | 385.002.000 | 3.071 |
| Ativos e situação das inativas | 409.987.500 | 3.071 |
| Ativos e situação, motivo e data das inativas | 472.084.000 | 3.465 |

A última variante ultrapassa o orçamento inicial de 3 KiB do cliente em 393 bytes. O total considera tabelas binárias, sem o código do leitor. O arquivo tem 39.916.000 bytes de folga usando 512.000.000 bytes como teto conservador. A elegibilidade e a permanência em cache não foram testadas.

## Retomar com arquivos locais

Na raiz, execute `sha256sum -c lab/range-cep/dezembro-2026.sha256`. Os arquivos em tmp estão fora do Git. As duas tabelas devem acompanhar a mesma versão do objeto. O arquivo não contém um cabeçalho com os parâmetros de leitura.

Para reproduzir a partir dos 40 mil arquivos C5 e C6 em `data/exports/{ativos,inativos}-2026-12/assets`, use Linux little-endian, GCC com C++20, OpenMP e zlib. Mantenha as asserções habilitadas, pois alguns programas executam operações de E/S dentro delas. A sequência abaixo sobrescreve os resultados locais.

```sh
set -e
mkdir -p tmp/range-cep
for prog in extract prefix status; do
  g++ -std=c++20 -O3 -march=native -fopenmp "lab/range-cep/$prog.cpp" -lz -o "tmp/range-cep/$prog"
done
tmp/range-cep/extract
tmp/range-cep/prefix --joint >tmp/range-cep/joint.log
tmp/range-cep/status --details >tmp/range-cep/details.log
cat tmp/range-cep/details.log
sha256sum -c lab/range-cep/dezembro-2026.sha256
```

A última linha esperada do log é `74791846 verified 472084000 bytes`. Para outra competência, ajuste os caminhos, as contagens de controle e os parâmetros específicos de dezembro. Recalcule as tabelas e as dimensões dos blocos.

## Próximos passos

1. Projetar a margem de crescimento com o [histórico mensal](../bitmap-local/crescimento.csv). A linha de janeiro de 2025 agrega dois meses devido à partição ausente em dezembro de 2024. O [estudo de sementes](../bitmap-local/sementes.cpp) usa o índice numérico anterior, não o particionamento do objeto final.
2. Implementar um leitor independente que valide os dígitos verificadores, interprete a ordem em base 36 e incorpore ambas as tabelas. Para ordem 0001, ler 966 bytes em `(raiz % 444000) * 966`. Para as demais, ler 1.016 bytes em `428904000 + ((raiz + 7919 * (ordem - 1)) % 42500) * 1016`. O fim inclusivo é início mais comprimento menos um. Há uma ordem alfanumérica na base.
3. Conferir o arquivo gravado com casos ativos, ausentes, todas as situações, escapes e blocos extremos. Testar uma única resposta HTTP 206, Content-Range correto e ausência de recompressão. Versionar objeto e cliente juntos antes de qualquer publicação.
