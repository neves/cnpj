# Espaço ocupado pelos quatro históricos do CNPJ

Análise local de 20 de dezembro de 2026. Os quatro bancos cobrem 42 comparações entre maio de 2023 e novembro de 2026. Foram preservadas as duas comparações de estabelecimentos com cobertura parcial. Uma alteração ocupa dois eventos, uma inclusão ou exclusão ocupa um. Nenhum banco de origem foi alterado.

## Resultados nos arquivos completos

**Para consulta direta, a primeira medida é gerar a cópia final com `VACUUM INTO`.** O conjunto passou de 27,23 para 24,04 GiB, economizando 3,19 GiB (11,7%) sem mudar colunas, chaves ou visões. Estabelecimentos responde por 75,8% do tamanho inicial e por 2,39 GiB dessa economia.

| Histórico | Eventos | Original (GiB) | VACUUM (GiB) | Zstd do original (GiB) |
|---|---:|---:|---:|---:|
| Empresas | 31.570.485 | 2,281 | 2,004 | 0,668 |
| Simples | 52.553.584 | 1,964 | 1,722 | 0,291 |
| Sócios | 32.160.201 | 2,351 | 2,066 | 0,683 |
| Estabelecimentos | 119.045.703 | 20,631 | 18,245 | 5,670 |
| **Total** | **235.329.973** | **27,226** | **24,037** | **7,311** |

As colunas são alternativas independentes. O total usa os bytes antes do arredondamento. Para arquivamento, o Zstd nível 3 economiza 19,91 GiB (73,1%) se o arquivo comprimido substituir a cópia de consulta. O SQLite comum exige descompactação para consultar. Manter as duas versões no mesmo disco aumenta o uso total.

Os arquivos têm páginas de 16 KiB, tabelas `WITHOUT ROWID`, nenhuma página na lista livre e nenhum índice secundário para descartar. As visões não materializam linhas. A inspeção das páginas encontrou cerca de 3,29 GiB de espaço livre interno. O `VACUUM` reduz essa folga. Como o gerador reconstrói cada banco, o ganho precisa ser reaplicado a cada geração.

### Espaço fora dos bancos

Os 76 diffs específicos das quatro tabelas em `tmp/historico/` ocupam mais 9,64 GiB. Os 22 diffs gerais compactados, compartilhados com as tabelas menores, ocupam 3,69 GiB. Mover esses downloads para o outro disco liberaria **13,33 GiB no SSD** sem alterar o tamanho dos históricos. O gerador precisaria consultar o novo caminho para evitar downloads duplicados. O diretório temporário dos diffs descompactados já usa o cache em `/home` nesta máquina. O cálculo não inclui o diff local reconstruído de sócios, que convém manter.

## Alternativas de esquema

**Projeção de 16,51 GiB para o conjunto**, com economia de 10,71 GiB (39,4%) sobre o original. O valor já inclui a reorganização das páginas. É uma estimativa por amostragem, sem medição de velocidade de leitura. A primeira mudança de esquema a testar em escala integral seria a de estabelecimentos, responsável por cerca de 79% da economia projetada.

| Histórico | Só VACUUM, medido | VACUUM e mês inteiro, estimado | Melhor variante testada, estimada | Economia sobre original |
|---|---:|---:|---:|---:|
| Empresas | 2,004 | 1,828 | 1,686 | 0,595 |
| Simples | 1,722 | 1,421 | 0,783 | 1,180 |
| Sócios | 2,066 | 1,884 | 1,884 | 0,467 |
| Estabelecimentos | 18,245 | 17,564 | 12,159 | 8,472 |
| **Total em GiB** | **24,037** | **22,697** | **16,511** | **10,714** |

Em todas as variantes, a competência foi representada por um inteiro de 1 a 42. O texto de sete bytes `YYYY-MM` pode ficar uma vez em `competencias`, com a visão de consulta expondo o mês original. Isso economizaria aproximadamente 1,34 GiB além do `VACUUM`. A mudança exige manter identificadores estáveis e confirmar que filtros mensais continuam usando a chave primária.

### Estabelecimentos

Há 46.348.021 alterações com duas versões completas. Na amostra, mudaram em média **2,57 dos 27 campos** fora da chave. Em 86,1% dos pares, no máximo três campos mudaram. Em dezembro de 2023, `nome_fantasia` mudou em 53.212 dos 56.579 pares amostrados. Nos demais meses predominam a data, o motivo e a situação cadastral.

O menor protótipo guarda a versão anterior completa e um objeto JSONB apenas com os valores novos dos campos alterados. Inclusões e exclusões continuam com seus dados completos. A chave inclui mês, CNPJ completo e `mudanca_id`. Os nomes das propriedades são números curtos que representam posições fixas das colunas. Essas posições precisam ser versionadas. Uma propriedade ausente significa valor inalterado e uma propriedade presente com valor nulo significa remoção do valor. Usar apenas `coalesce` perderia essa distinção.

| Formato de estabelecimentos após reorganização | Amostra em bytes | Projeção em GiB |
|---|---:|---:|
| Dois eventos completos para cada alteração, mês textual | 97.828.864 | 18,245 |
| Mesmo formato, mês inteiro | 94.175.232 | 17,564 |
| Segundo evento com apenas os valores alterados e máscara de bits | 72.663.040 | 13,552 |
| Uma linha com colunas opcionais para valores alterados e máscara de bits | 72.286.208 | 13,482 |
| Uma linha com os novos valores em JSONB | 65.191.936 | 12,159 |

A máscara identifica quais colunas mudaram, inclusive quando o novo valor é nulo. Para consumidores sem suporte a JSONB, a variante de 13,48 GiB é uma opção em SQL convencional. Ambas exigem reconstruir as visões e avaliar o custo das consultas. A alternativa JSONB deve preservar tipos e prever tratamento para valores binários se surgirem no futuro.

### Simples

Na amostra, 47,4% das alterações mudaram quatro campos. A versão com colunas opcionais e máscara de bits chegou a uma projeção de 1,21 GiB. A menor representação usou um inteiro por versão e uma linha por operação, com um segundo inteiro nas alterações.

Cada versão usa dois bits para as opções e quatro grupos de 15 bits para datas. Zero continua significando data zero. O código de data é `(ano - 2000) * 372 + (mês - 1) * 31 + dia`. A faixa escolhida comporta os anos de 2000 a 2087. A varredura dos 52.553.584 eventos encontrou zero valores fora dos tipos e intervalos aceitos. Essa verificação testa representabilidade, sem validar o calendário.

O protótipo ocupou 4.227.072 bytes, ante 9.289.728 no controle reorganizado. Uma implementação precisa rejeitar ou tratar explicitamente datas fora da faixa, valores nulos e opções novas. Deve também evitar perdas ao ler inteiros de 62 bits em JavaScript, por exemplo decodificando no SQL antes de entregar os campos ao cliente.

### Empresas

Em 74,3% das alterações amostradas mudou um único campo. A razão social mudou em 27.753 de 35.716 pares, por isso o texto mais longo frequentemente precisa aparecer nas duas versões. O JSONB com as mudanças economizaria cerca de 0,14 GiB além do mês inteiro. É uma prioridade menor que aplicar a mesma técnica em estabelecimentos.

### Sócios

São 19.028.166 inclusões e 13.132.035 exclusões, sem pares de alteração. Mantenha a multiplicidade e `mudanca_id`. Uma coincidência de nome não comprova identidade.

Os nomes somam 813.868.506 bytes de texto. Uma tabela experimental com os 11.139.455 nomes distintos e chave inteira ocupou 393.494.528 bytes. Com índice único sobre o nome, subiu para 780.500.992 bytes, ainda sem as referências nos 32 milhões de eventos. Um dicionário sem esse índice poderia economizar espaço, mas teria custo de construção e consulta. A projeção considera apenas competência inteira e reorganização de páginas para sócios.

## Como foram obtidos os números

- Uso de disco em GiB, com 1 GiB igual a 1.073.741.824 bytes. Os originais somam 29.233.446.912 bytes. As cópias reorganizadas somam 25.809.371.136 bytes. Os fluxos comprimidos somam 7.850.565.901 bytes.
- Originais abertos para leitura. Executei `VACUUM INTO` com SQLite 3.53.1 em cópias temporárias no outro disco, mantendo páginas de 16 KiB. Conferi a contagem de cada mês contra `inclusoes + exclusoes + 2 * alteracoes` em `competencias` nas 168 combinações de mês e tabela. Para Zstd 1.6.0, contei os bytes de saída em fluxo com nível 3, duas threads, checksum e tamanho de entrada informado. Não retive os arquivos de teste.
- A comparação de esquemas usou 1.175.951 eventos dos 42 meses, com 158.274 de empresas, 262.412 do Simples, 160.771 de sócios e 594.494 de estabelecimentos. A seleção determinística manteve juntas as duas versões de cada alteração. Para reproduzir o recorte, use a expressão abaixo com `m = 12 * ano + mês`, `ordem = cnpj_ordem` em estabelecimentos e zero nas demais tabelas.

```sql
((cnpj_basico % 10007) * 3733 + ordem * 2903 + m * 7639) % 10007 < 50
```

- As amostras foram gravadas em ordem de chave, sem índices secundários, em tabelas `WITHOUT ROWID` com páginas de 16 KiB. Cada alternativa foi comparada com uma tabela de controle com os mesmos eventos e mês textual. Todas passaram por `VACUUM`. Para as projeções, multipliquei o tamanho do banco completo reorganizado pela razão entre os tamanhos da variante e do controle amostral. A amostra não mede o tempo das consultas nem garante o tamanho final após migração.
- A validação reconstruiu as versões em ordem de chave, comparando valores e tipos, inclusive campos que passaram para `NULL`. Antes de migrar, repita a comparação no conjunto completo, preserve a cobertura parcial, valide as consultas por competência e CNPJ e confira se as visões mantêm o plano de acesso por chave.
- O limite adotado foi o da [referência anterior de compactação](benchmark-vacuum-estabelecimentos-2026-09.md), 33 min 16 s. Os ensaios terminaram dentro do limite. A comparação trata de espaço ocupado, sem classificação de desempenho.
