# Objeto de dezembro de 2026 com páginas compartilhadas

O objeto gerado tem **426.369.024 bytes**. Sobram 85.630.976 bytes até
512.000.000. O módulo ES para navegador ocupa 4.616 bytes minificado ou
3.051 bytes com gzip nível 9, incluindo 1.352 bytes de tabelas antes da
conversão para Base64. O cliente faz uma única leitura de 1.024 bytes por
CNPJ válido. Os totais são da competência de dezembro e dependem da distribuição
dos registros. Recalcule a ocupação máxima antes de gerar outra competência.

## Uso no navegador

Para consultar uma competência, importe apenas o cliente dela (3.051 bytes
com gzip). A mesma função aceita a URL do objeto ou um arquivo local.

```js
import { criarClienteCnpj, validate } from "./client.mjs";

const id = "00000000000191";
const buscar = criarClienteCnpj("/2026-12/pages.bin");
if (validate(id)) console.log(await buscar(id));
```

O cliente já verifica os dígitos antes de buscar. Use `validate` separadamente
quando precisar mostrar o resultado da validação antes da consulta.

Para consultar um arquivo selecionado pelo usuário, passe o `File` à mesma
função. Ela lê apenas 1.024 bytes por consulta, sem enviar o arquivo à rede.
Escolha a mesma competência do cliente. A verificação do tamanho detecta
arquivos truncados, mas não distingue versões de tamanho idêntico.

```js
import { criarClienteCnpj } from "./client.mjs";

const arquivo = document.querySelector('input[type="file"]').files[0];
const buscar = criarClienteCnpj(arquivo);
console.log(await buscar("00000000000191"));
```

### Apenas validação

Para validar sem carregar o cliente ou os dados mensais, use o módulo
independente de 219 bytes com gzip.

```js
import { validate } from "./validate.mjs";
validate("00000000000191"); // true
```

### Várias competências

Para reutilizar o mesmo código entre meses, importe o cliente estável
(1.565 bytes com gzip) e os dados da competência (1.495 bytes para dezembro).

```js
import { criarClienteCnpj } from "./core.mjs";
import dezembro from "./2026-12.mjs";

const buscar = criarClienteCnpj(dezembro);
console.log(await buscar("00000000000191"));
```

Por padrão, o cliente busca `pages.bin` ao lado do módulo mensal. Passe
`criarClienteCnpj(dezembro, urlOuArquivo)` para escolher outro destino.
O módulo estável também exporta `validate`.

### Distribuição

Execute `bun lab/range-cep/build-client.mjs 2026-12` na raiz. O build usa
[os dados do mês](months/2026-12.json) e dispensa o binário de 426 MB.
Publique apenas os módulos desejados de `tmp/range-cep/`. Cada build
substitui o cliente integrado. Versione sua URL junto com a do objeto.
Sirva o objeto por HTTPS com suporte a Range, sem redirecionamento ou
recompressão. Em acesso entre origens permita a origem e exponha
Content-Range via CORS.

## Contrato da consulta

O módulo aceita 14 caracteres sem pontuação, raiz numérica e ordem numérica
ou alfanumérica em maiúsculas. Formato inválido gera TypeError. DV incorreto,
ordem 0000 e estabelecimento ausente retornam null. Os campos seguem os
valores internos do [formato de referência](README.md).

- Ativo retorna `[1, abertura, flags, cnae, cep, telefone1, telefone2]`. O 1
  é o marcador interno de ativo, correspondente à situação 02.
- Demais situações retornam `[situacao * 100 + motivo, dataSituacao]`.
- As datas em dias desde 23/10/1891 usam 65535 para ausência. Os telefones
  ausentes usam zero. O código de flags mantém a natureza e os indicadores
  originais. A ordem 0001 não determina a classificação de matriz.

## Escolha da representação

O programa `options.cpp` calcula o comprimento dos registros reais, arredonda
cada grupo para bytes e testa a ocupação de duas páginas com deslocamento de
512 bytes. Inclui uma página final em cada parte. Explora N de 720.000 a
830.000 de 2.000 em 2.000 para as máscaras e M de 48.000 a 90.000 de 250
em 250 para as filiais. A referência de raízes usa N de 776.000. As variantes
com máscara recalculam o Huffman sem as ausências, reservando frequência 1
para o símbolo zero. A parte de filiais usa essa mesma tabela.

| Presença de 0001 | Bytes da parte de raízes |
| --- | ---: |
| Ausência dentro do Huffman | 397.312.512 |
| Um bit por raiz | 401.408.512 |
| Atalho para oito presentes | 396.288.512 |
| Atalhos para oito presentes ou oito ausentes | 395.264.512 |

As 1.429.573 raízes com outras ordens têm 0001 na base completa. A maior
tem 9.998 outras ordens e precisaria de 853.158 bits só para os corpos dos
registros. Agrupar a raiz inteira inviabiliza uma leitura de 1.024 bytes.

| Ordens por grupo | Máscara, bytes da parte de filiais | Sequência inicial com escape, bytes |
| --- | ---: | ---: |
| Uma, ordem original | 32.128.512 | — |
| Uma, código curto para 0002 | 31.488.512 | — |
| Duas | 31.104.512 | 31.104.512 |
| Quatro | 31.872.512 | 31.872.512 |
| Oito | 38.912.512 | 38.912.512 |
| 16 ou 32 | Sem encaixe na grade | Sem encaixe na grade |

Em 1.412.466 raízes as ordens adicionais são consecutivas desde 0002.
O teste de sequências usa um bit de seleção e o comprimento menos um ou
uma máscara literal para lacunas. A redução de bits nos grupos de quatro
e oito não reduziu o número de páginas. Para pares, uma máscara de dois
bits é suficiente e dispensa essa seleção.

## Localização e leitura

Cada resposta começa no cabeçalho de uma página. Leia o deslocamento de
dois bytes little-endian, retire o segundo cabeçalho e avance pelo
deslocamento. Os dados anteriores ao deslocamento são a continuação do
grupo anterior. Cada janela dispõe de 1.020 bytes úteis. Os picos observados
incluindo o deslocamento foram 1.004 e 970 bytes. O binário usa a convenção
de bits de [bits.hpp](bits.hpp), 50 centros de abertura e 64 CNAEs frequentes.

- Ordem 0001 usa `i = raiz % 772000` e início `512 * i`. Para as raízes
  `i + j * 772000` menores que 100 milhões, a cada oito posições leia
  00 para nenhuma, 01 para todas ou 1 seguido de uma máscara de oito bits.
  O bit menos significativo marca a primeira posição. Leia só os registros
  presentes.
- Para as demais ordens, calcule `id = ordemDecimal - 2` ou, se houver letra,
  `id = 10000 + ordemBase36 - 2`. O par é `k = floor(id / 2)`.
  Use `i = (raiz + 7919 * (k + 1)) % 60750` e início `395264512 + 512 * i`.
  Leia a contagem de pares em oito bits. Cada par contém o quociente inteiro
  da raiz por 60.750 em 11 bits, o código de k e uma máscara de dois bits.
  O código 0 representa o primeiro par. Após 1 leia cinco bits, com zero
  indicando mais 21 bits para k. Leia os registros na ordem dos bits 0 e 1.

## Reprodução e verificação

Execute na raiz com Node 26, Bun 1.4.5 e GCC C++20 em Linux little-endian.
Mantenha as asserções habilitadas. A entrada é o objeto anterior e suas
tabelas. Os arquivos gerados ficam fora do Git.

```sh
set -e
sha256sum -c lab/range-cep/dezembro-2026.sha256
node lab/range-cep/simplify.mjs --compact
for prog in recode options write-pages; do
  g++ -O3 -march=native -std=c++20 "lab/range-cep/$prog.cpp" -o "tmp/range-cep/$prog"
  "tmp/range-cep/$prog"
done
bun lab/range-cep/build-client.mjs
sha256sum -c lab/range-cep/pages-2026-12.sha256
node lab/range-cep/check-records.mjs
bun lab/range-cep/check-http.mjs
```

A comparação com o objeto anterior verificou todos os campos decodificados
dos 74.791.846 estabelecimentos, inclusive a ordem E08G, e a ausência nas
demais posições de 0001. O teste cobre 699 consultas HTTP e 699 leituras locais em cada uma das duas versões do cliente. Os casos incluem
todas as situações, ausências, limites, DV incorreto, resposta truncada,
redirecionamento, Range ignorado e Content-Range ausente ou incorreto.
Os testes não verificam a configuração de produção do R2 nem o cache da CDN.
