# Comparação do C3 com 12 bytes por registro

A execução de dezembro de 2026 leu 19.900 binários C3 e 28.951.681 registros. O teste normaliza CEPs em memória e usa libdeflate GZIP nível 12 com quatro threads. Não grava assets. A execução levou 124,494 s, abaixo dos 134,71 s da compactação anterior. Para repetir, use a raiz do repositório.

```sh
g++ -O3 -std=c++20 -fopenmp lab/autocomplete-assets/bench12.cpp -ldeflate -o tmp/bench12
timeout 124.494s tmp/bench12 data/exports/autocomplete-v3-2026-12/assets
```

| Medida em bytes | C3 publicado | Protótipo |
|---|---:|---:|
| Total GZIP | 783.656.293 | 779.989.589 |
| Mediana | 39.379 | 39.211 |
| P95 | 40.671 | 40.466 |
| Máximo | 42.373 | 41.998 |

O C3 com apenas CEP normalizado somou 783.646.783 bytes no teste anterior. Frente ao C3 publicado, 18.915 arquivos diminuíram, 967 cresceram e 18 mantiveram o tamanho. A normalização converteu 4.750 zeros em nulo e completou 1.504 CEPs de sete dígitos.

O protótipo usa a assinatura experimental C5. A coluna 2 guarda o par Simples/MEI nos bits 0–2, porte nos bits 3–4, filial no bit 5, o bit superior da natureza no bit 6 e o prefixo da razão social no bit 7. A coluna 3 contém os oito bits baixos do prefixo da natureza jurídica. O prefixo 511 representa 888. O teste recalcula o dígito final e confere os campos reempacotados em cada registro. As demais colunas mantêm a ordem do C3. O formato exige outro decodificador.
