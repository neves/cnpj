# SQLite com respostas prontas para a API de CNPJ

Para acelerar a origem, a melhor combinação medida foi **um SQLite com chave inteira, páginas de 4 KiB e um BLOB gzip por CNPJ**. Para economizar disco, o DEFLATE com dicionário chegou perto do tamanho das bases originais. O servidor padrão continua a montar o JSON durante a consulta. Este diretório contém um experimento local de leitura, sem publicação.

## Teste de dezembro de 2026

Os dez arquivos do projeto ocupam 18.566.107.136 bytes. Materializei 196.010 respostas completas, com códigos e descrições, da amostra estratificada de [cnpj-json](../../cnpj-json). Usei a mesma competência, 128 janelas de 2.048 raízes e o mesmo esquema das respostas individuais. As 13 variantes tiveram seu conteúdo conferido para 2.080 chaves com gzip e sem gzip, totalizando 54.080 verificações. Para cada formato que suporta gzip, a resposta na rede usa os bytes já comprimidos quando o cliente anuncia gzip. Nos demais formatos o corpo HTTP está descomprimido.

| Formato | Arquivos medidos | SQLite da amostra em MB | Base completa em GB | GET/s aleatórios | GET/s repetidos |
|---|---:|---:|---:|---:|---:|
| Consulta às bases originais | 10 | — | 18,57 medidos | 412 | 713 |
| JSON UTF-8, 16 KiB | 1 | 327,40 | 124,93 | 1.366 | 3.095 |
| Gzip, 4 KiB | 1 | 177,01 | 67,54 | 1.571 | 2.851 |
| Gzip, 4 KiB, primeiro dígito | 10 | 177,11 | 67,58 | 1.571 | 2.851 |
| Gzip, 4 KiB, dois dígitos | 94 | 177,93 | 67,89 | 1.505 | 2.890 |
| Gzip, 16 KiB | 1 | 162,82 | 62,13 | 1.373 | 2.822 |
| DEFLATE com dicionário, 4 KiB | 1 | 61,58 | 23,50 | 1.093 | 1.835 |
| DEFLATE com dicionário, 16 KiB | 1 | 59,49 | 22,70 | 1.032 | — |

Usei GB e MB decimais. As projeções multiplicam bytes por linha por 74.791.845 estabelecimentos numéricos. Incluem a estrutura dos SQLite gerados por inserção ordenada, mas excluem espaço de trabalho, versões anteriores, backups e eventuais correções. Não gerei o arquivo nacional. A distribuição de empresas com muitos sócios, a repetição de dados entre filiais e a ocupação das páginas podem mudar os valores. No formato com dicionário, usei 32 KiB treinados com as primeiras 10 mil respostas. Excluindo essas linhas, a média do conteúdo comprimido sobe de 285 para 288 bytes. O dicionário adicional é necessário a cada versão e deve ser protegido como os dados.

### Desenho recomendado

```sql
PRAGMA page_size = 4096;
CREATE TABLE answers (
  id INTEGER PRIMARY KEY,
  body BLOB NOT NULL
);
SELECT body FROM answers WHERE id = ?;
```

O número completo com DV cabe na chave inteira. Valide a string de 14 dígitos antes da conversão e preserve o CNPJ com zeros no JSON. Para cobrir a única ordem alfanumérica da competência e novas chaves alfanuméricas, use uma tabela de exceções com chave textual. Este protótipo só gera a tabela numérica. O servidor padrão já aceita ordens alfanuméricas com raiz numérica.

- A [chave INTEGER PRIMARY KEY](https://www.sqlite.org/rowidtable.html) é o próprio identificador da árvore SQLite. Não crie um índice repetido. Na comparação com chave TEXT e WITHOUT ROWID, o gzip em páginas de 4 KiB passou de 177,01 para 241,59 MB na amostra. As duas variáveis mudam juntas. A [documentação do SQLite](https://www.sqlite.org/withoutrowid.html) explica a diferença para registros grandes.
- Um registro gzip independente permite devolver o BLOB diretamente com Content-Type application/json, Content-Encoding gzip e Vary Accept-Encoding. Sem gzip aceito, o servidor descomprime. O leitor experimental testa o token simples gzip e identity. Para produção, trate a negociação completa de qualidade HTTP. O formato com dicionário precisa ser descomprimido no servidor. Não é um gzip autocontido.
- No teste separado de 2.080 chaves com aproximadamente 4 MiB de cache SQLite total, gzip de 4 KiB precisou em média de 1,063 páginas ausentes por consulta com arquivo único, 1,087 com dez e 1,211 com dois dígitos. Páginas de 16 KiB no arquivo único reduziram o número para 0,986, mas elevaram o volume dessas páginas de 4.354 para 16.148 bytes por consulta. Esses são contadores do SQLite, não operações físicas de disco.
- Das cem combinações, 94 apareceram na amostra. Na base numérica completa, o prefixo 08 tem 1.185.033 registros e o 99 tem um. Calculei os totais somando os bits de 0001 por trecho de 125.000 bytes e o número de registros entre as entradas correspondentes do diretório de filiais. Separar por prefixo pode facilitar entrega e recuperação de arquivos. Não justifica mais conexões pela velocidade observada.
- Para trocar o mês, crie a versão em outra máquina, valide a integridade do SQLite, a contagem de chaves e a equivalência das respostas. Envie o artefato compactado ou em partes para uma pasta nova. Mantenha a base anterior para reversão. Dois SQLite gzip de 4 KiB ocupam cerca de 135 GB, sem os originais nem espaço temporário. Dois com dicionário ocupam cerca de 47 GB. A materialização repete conteúdo compartilhado e torna uma correção de catálogo potencialmente cara. O protótipo usa journal e sincronização desabilitados **apenas** na geração descartável de arquivos novos.

## Limitações e reprodução

Médias de duas execuções locais por cenário no Bun 1.4.5, quatro clientes concorrentes, 640 MiB no grupo do servidor, sem swap, 12,5% de uma CPU lógica e sem o limitador operacional de 50/s. A validação, as rotas e os cabeçalhos de cache passam pelo mesmo handler. A carga recebe e decodifica a resposta, conferindo a chave. Não há TLS, túnel ou CDN. Os testes aleatórios da tabela usam a série cold, 3,5 s por execução, mesmo SSD das fontes, ordem das variantes invertida na segunda passagem e pedido de descarte de páginas dos arquivos antes de cada execução. A série hot alterna 100 chaves por 4 s. A primeira série random teve discos e cache do sistema diferentes e fica somente nos dados brutos. A amostra materializada cabe na RAM do host, enquanto as fontes completas são maiores. O procedimento aproxima o início a frio, sem simular um banco nacional com tráfego sustentado. Os percentis altos sofrem com a limitação periódica de CPU. Para gzip de 4 KiB, p95 ficou entre 2,09 e 2,11 ms e p99 entre 60 e 62 ms. A origem atual ficou entre 52 e 58 ms no p95 e entre 71 e 76 ms no p99.

Use um workspace privado já preparado por lab/cnpj-json/run.sh. Os arquivos intermediários contêm dados cadastrais. Reserve cerca de 4 GB na pasta privada e 2 GB temporários no volume da base. Para cada etapa de construção o limite é o tempo da referência individual anterior (28,8326 s neste ambiente). O teste HTTP limita a vida de cada serviço a 6 s e a carga a 5 s. Requer Linux, cgroup v2, systemd de usuário, jq, Bun e o ambiente Python do experimento anterior.

```sh
export LAB=/caminho/privado/do/experimento-json
export DATA=/caminho/da/release/2026-12
bash lab/cnpj-origin/sqlite/reproduce.sh
report="$PWD/lab/cnpj-origin/sqlite/report.py"
(cd "$LAB/sqlite-lab" && python "$report")
```

Os [resultados](results.json) contêm as medições por execução. O campo GB é a estimativa nacional. Os identificadores codificam compressão, tamanho da página, dígitos de prefixo e tipo de chave.
