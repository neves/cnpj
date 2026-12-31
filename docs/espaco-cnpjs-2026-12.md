# Espaço por campo no arquivo de CNPJs de dezembro de 2026

O arquivo contém 74.791.845 estabelecimentos, com 20 bytes por registro. O tamanho verificado em disco é de 1.495.836.900 bytes. A tabela usa MB decimais (1 MB = 1.000.000 bytes).

| Campo | Bits por registro | MB | % do binário |
|---|---:|---:|---:|
| CNPJ sem dígitos verificadores | 40 | 373,959225 | 25,000 |
| Telefone principal com DDD | 34 | 317,865341 | 21,250 |
| CEP | 27 | 252,422477 | 16,875 |
| Data de abertura | 16 | 149,583690 | 10,000 |
| Data da situação cadastral | 16 | 149,583690 | 10,000 |
| CNAE principal | 11 | 102,838787 | 6,875 |
| Natureza jurídica | 8 | 74,791845 | 5,000 |
| Situação cadastral | 3 | 28,046942 | 1,875 |
| Porte da empresa | 2 | 18,697961 | 1,250 |
| Matriz ou filial | 1 | 9,348981 | 0,625 |
| Optante pelo Simples | 1 | 9,348981 | 0,625 |
| Optante pelo MEI | 1 | 9,348981 | 0,625 |
| Total | 160 | 1.495,836900 | 100,000 |

Cada valor em MB corresponde ao número de registros multiplicado pelos bits do campo e dividido por 8.000.000. Os campos compartilham bytes, por isso o rateio pode incluir frações de byte. Registros com valores ausentes ocupam o mesmo espaço dos demais.

O [arquivo de dicionários](../lib/cnpjs/dicionarios.json) de CNAEs, naturezas jurídicas e DDDs ocupa mais 12.929 bytes. O total com os dicionários é de **1.495,849829 MB**.

## Dados fora do arquivo

Os campos abaixo ocupam 0 MB neste formato. O tamanho que teriam se fossem incluídos depende da codificação escolhida.

- Empresa — razão social, qualificação do responsável, capital social e ente federativo responsável.
- Estabelecimento — nome fantasia, motivo da situação cadastral, CNAEs secundários, situação especial e sua data.
- Endereço — tipo de logradouro, logradouro, número, complemento, bairro, município, UF, cidade no exterior e país. Apenas o CEP está armazenado.
- Contato — segundo telefone e fax com seus DDDs e e-mail.
- Simples e MEI — datas de opção e exclusão.
- Quadro societário — todos os campos dos sócios e representantes.

Os dígitos verificadores do CNPJ são calculados a partir da raiz e da ordem. Não há cabeçalho, índice auxiliar ou bits de preenchimento no binário.
