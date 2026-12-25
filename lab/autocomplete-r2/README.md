# Experimento de autocomplete no R2

O cliente C5/C6 calcula a partição com o hash existente
`F = (raiz + 7919 × (ordem − 1)) mod 20000`. O transporte R2 localiza o
pacote com `F % 12` e o par de blocos ativo/inativo com `floor(F / 12)`.
Cada par tem 179.000 bytes, divididos em 69.000 para ativos e 110.000 para
inativos. Cada bloco começa com o comprimento do GZIP em 4 bytes
little-endian, seguido pelo GZIP original e preenchimento com zeros.

O mesmo módulo serve todas as competências do formato `fixed-v1`. Cada
tentativa de consulta de uma base utiliza um único GET Range no domínio
público do bucket. O cliente C5/C6 continua responsável pela validação do
CNPJ, decodificação e busca do cadastro.

Na raiz do projeto, com as credenciais do Cloudflare no ambiente do mise:

```sh
mise run autocomplete:r2 gerar 2026-12
mise run autocomplete:r2 publicar 2026-12
```

A tarefa publica os objetos `00.bin` a `11.bin` no prefixo
`autocomplete-experiment/2026-12/fixed-v1/` e imprime a URL do módulo.
Cada competência publicada é imutável. A geração informa o maior GZIP
de cada base e falha antes da publicação se uma partição exceder o bloco
reservado. Ative uma competência depois da publicação completa.

Importe o módulo pela URL impressa e escolha a competência no cliente.
Use as URLs padrão do cliente C5/C6 para identificar as duas bases.

```js
import { criarClienteCnpj } from "https://autocomplete.cnpjs.workers.dev/client.js";

const { createR2Fetch } = await import(urlDoModuloR2);
const { buscarCnpjCompleto } = criarClienteCnpj({
  fetch: createR2Fetch("2026-12"),
});
const cadastro = await buscarCnpjCompleto("00000000000191");
```

## Páginas por faixa de raiz

O cliente experimental `root-client.ts` consulta os arquivos `00.bin` a
`15.bin`. Cada objeto contém 65.536 páginas de 8.192 bytes. O endereço
depende apenas da raiz e da ordem numéricas. O cliente confere o
`Content-Range`, decodifica a página GZIP e verifica a presença da chave
antes de retornar o cadastro. Ativos e inativos compartilham o mesmo GET.

Compile o cliente com o repositório `cnpj-client` disponível no diretório
vizinho. O bundle incorpora o validador e os campos usados pelo C5/C6.

```sh
mise exec -- bun build lab/autocomplete-r2/root-client.ts \
  --target browser --minify --outfile tmp/r2-root-pages/client.mjs
g++ -O3 -std=c++20 -fopenmp lab/autocomplete-r2/page-root-export.cpp \
  -ldeflate -o tmp/r2-root-pages/export
tmp/r2-root-pages/export tmp/autocomplete-redistribution-stage tmp/r2-root-pages 0 12
mise exec -- bun lab/autocomplete-r2/check-root-client.ts \
  tmp/r2-root-pages/client.mjs http://local.test tmp/r2-root-pages
```

Passe ao exportador os índices dos objetos a gerar. Para testar no domínio
público, envie os objetos para um prefixo de teste e substitua
`http://local.test` pela URL desse prefixo. O teste usa objetos 00 e 12 e
confere cada resultado com o C5/C6.

O cliente de produção usa `https://r2-cache.cnpj.dpdns.org/` por padrão.
Publique `00.bin` a `15.bin` e o módulo `client.js` na raiz do bucket. A
base de dezembro de 2026 tem 74.791.845 registros no recorte numérico.
Valide a contagem e o tamanho exato de 536.870.912 bytes por objeto antes
de publicar o módulo.

```js
import { criarAutocompleteR2 } from "https://r2-cache.cnpj.dpdns.org/client.js";

const buscarCnpjCompleto = criarAutocompleteR2();
const cadastro = await buscarCnpjCompleto("00000000000191");
```
