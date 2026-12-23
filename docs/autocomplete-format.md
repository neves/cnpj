# Autocomplete C2

O projeto cnpj produz os dados. [cnpj-client](https://github.com/neves/cnpj-client) mantém o decoder e a demonstração. A distribuição ESM pública fica em `https://cdn.cnpjs.workers.dev/client.js`. Não há dicionário externo ou embutido.

## Estrutura

Cada GET retorna um GZIP completo. Para raiz inteira R e ordem O em base 36, use F = (R + 7919 × (O − 1)) mod 20000 e Q = piso(R / 20000). Escreva F com cinco dígitos e separe os três primeiros como pasta. Os DVs são conferidos antes da busca. Os inteiros abaixo usam little-endian.

| Posição | Conteúdo |
|---|---|
| 0 | ASCII C2 |
| 2 | F em 2 bytes |
| 4, 6 | Total N e quantidade M com ordem 0001, em 2 bytes cada |
| 8 | Bitmap de 625 bytes, bit Q a partir do menos significativo para ordem 0001 |
| 633 | N − M chaves de 5 bytes, cada uma com Q × 2²¹ + O |
| 633 + 5 × (N − M) | 14 colunas de N bytes e os textos UTF-8 |

As primeiras M linhas seguem os bits ligados em ordem crescente. As demais seguem as chaves em ordem crescente.

| Coluna | Campo |
|---|---|
| 0–1 | Diferenças de datas módulo 65536 em dias desde 1891-10-23. O valor acumulado 65535 representa nulo. |
| 2 | MEI e Simples nos dois pares de bits baixos, matriz/filial no bit 4 e prefixo da razão social no bit 7. |
| 3 | Porte inteiro com dois dígitos na saída. |
| 4–5 | Natureza jurídica inteira com quatro dígitos na saída. |
| 6–8 | Os cinco primeiros dígitos do CNAE usam 16 bits e o bit alto da coluna 8. Os demais sete bits guardam os dois dígitos finais. |
| 9–13 | Comprimentos em UTF-8 mais um, com zero para nulo. |

Os textos seguem em blocos de razão social, fantasia, CEP, número e complemento. O prefixo omitido é a raiz formatada como XX.XXX.XXX seguida de espaço.

## Atualizações

O Worker autocomplete-v2 hospeda os 20 mil binários. O Worker cdn publica somente client.js. O primeiro carregamento do módulo é separado da consulta. Um navegador pode revalidar a resposta com ETag, mas uma página aberta conserva o módulo já importado. Cada pedido usa o manifesto de uma versão do Worker. Durante a propagação, consultas consecutivas podem ver meses diferentes. Veja [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).

Novos valores numéricos de 2, 4 e 7 dígitos dispensam uma versão nova do client. Para mudanças incompatíveis de layout ou roteamento, reserve outra origem de dados, valide-a e só então atualize o módulo. Preserve os hosts anteriores. A origem autocomplete.cnpjs.workers.dev continua com a base C1 de dezembro de 2026 para cnpj-client 0.0.1. Ela não acompanha as atualizações C2.
