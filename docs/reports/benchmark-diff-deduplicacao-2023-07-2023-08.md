# Desempenho do diff e da deduplicação de empresas

Medições locais em 12 de dezembro de 2026 com Bun 1.4.5 e SQLite 3.54.1.
As consultas foram executadas na mesma máquina, em sequência. Os bancos
originais foram abertos apenas para leitura.

## Seleção de chaves do diff

O teste comparou os índices completos de julho e agosto de 2023 preservados
em `sqlite/.before-v6/`. O cronômetro mediu o preenchimento de
`temp.changed` em memória. A criação dos hashes, a leitura das linhas de
origem e a gravação das versões no diff ficaram fora dessa medição.

O plano anterior fazia duas varreduras com uma busca por chave para cada
linha. O novo plano apresentou dois `MERGE (EXCEPT)` sem ordenação temporária.
A consulta inclui a quantidade de cópias de cada sócio. O caminho de
`empresas` com dois bitmaps válidos permaneceu inalterado.

| Categoria | Chaves candidatas | Antes (s) | Depois (s) | Redução |
|---|---:|---:|---:|---:|
| Estabelecimentos | 965.215 | 44,689 | 20,909 | 53,2% |
| Sócios com cache aquecido | 397.379 | 16,730 | 10,310 | 38,4% |

Cada linha usa a média de duas execuções por versão, na ordem anterior,
nova, nova, anterior. Conferimos a igualdade dos conjuntos de chaves com
`EXCEPT` nos dois sentidos após cada execução.

- Estabelecimentos, com 57.156.640 e 57.566.793 registros de origem.
  Tempos em segundos de 46,754, 20,616, 21,202 e 42,623.
- Sócios, com 22.978.660 e 23.117.423 registros de origem. Na primeira
  série, os tempos em segundos foram 48,180, 16,135, 12,568 e 17,386.
  A diferença entre as duas execuções da versão anterior motivou uma
  segunda série após a leitura sequencial dos dois arquivos de índice.
  Usamos na tabela a segunda série, com 16,776, 10,326, 10,293 e 16,683 segundos.

## Diff de estabelecimentos com escrita das versões

Usamos as bases v6 com `cnpj_basico < 1000000`, totalizando 1.076.825 linhas
em julho e 1.076.983 em agosto. Os índices foram construídos antes da
medição. Cada execução incluiu a seleção das chaves, a busca nas duas
origens e a inserção das versões em uma tabela de diff em memória.

| Versão | Tempos (ms) | Mediana (ms) |
|---|---|---:|
| Anterior | 1.487, 679, 678 | 679 |
| Nova | 406, 407, 405 | 406 |

A mediana caiu 40,2%. As 5.594 linhas gravadas foram idênticas, incluindo
os campos de controle. A amostra cobre uma faixa de raízes e não mede
escrita em disco nem o tempo total do processo mensal.

## Deduplicação de empresas

Copiamos as 54.685.085 linhas preservadas de agosto com os respectivos
rowids. Como os CSVs originais já não estavam disponíveis, reconstruímos
as cinco linhas descartadas com os rowids, raízes e pontuações registrados
em `_cnpj_removed`. Usamos valores sintéticos nos campos que determinam
a pontuação. A entrada ficou com 54.685.090 linhas.

| Versão | Tempo (s) | Linhas removidas |
|---|---:|---:|
| Classificar todas as empresas | 265,829 | 5 |
| Classificar apenas as raízes repetidas | 68,875 | 5 |

O tempo caiu 74,1%. Cada versão passou uma vez pela transformação, com as
outras categorias vazias. O teste incluiu a criação do índice de raiz,
a auditoria e a exclusão das duplicatas. Excluímos o tempo de cópia dos
dados e de restauração do estado inicial. A versão anterior rodou primeiro.
O índice foi removido antes de testar a versão nova. Os arquivos temporários
usaram o SSD e a cópia de teste usou `synchronous=OFF`. O cache do sistema
operacional pode variar entre execuções.

As duas versões reproduziram os cinco registros da auditoria original,
incluindo as linhas mantidas e removidas, as raízes e as pontuações.

## Empresas com bitmap e EXCEPT ordenado

Em 12 de dezembro de 2026, comparamos 54.287.871 empresas de julho com
54.685.085 de agosto. Usamos uma cópia temporária da tabela de julho e
abrimos a de agosto em modo somente leitura. As duas sequências abaixo
seguiram a ordem anterior, nova, nova, anterior, sem limpar o cache do sistema.

| Etapa | Estratégia | Primeira execução (s) | Segunda execução (s) |
|---|---|---:|---:|
| Seleção das chaves | JOIN | 17,707 | 17,437 |
| Seleção das chaves | EXCEPT | 7,652 | 7,871 |
| Diff de empresas em memória | XOR e JOIN | 88,523 | 22,538 |
| Diff de empresas em memória | Inclusões por bitmap e EXCEPT | 37,193 | 22,094 |

Na seleção isolada, as duas estratégias encontraram 606.566 chaves.
A média caiu de 17,57 s para 7,76 s (55,8%). Nesse teste, o JOIN recebeu
inclusões e exclusões em duas passagens pelo bitmap. O EXCEPT recebeu
apenas as inclusões e encontrou as exclusões e alterações nos índices.

O segundo teste inclui as buscas de registros completos nas duas bases e a
gravação do diff de empresas em memória. A ordem de execução e o cache
influenciaram os tempos. As melhores execuções diferiram em apenas 0,44 s.
Não extrapolamos o ganho da seleção para o processamento mensal completo.
Em cada execução, comparamos todas as colunas com o diff de agosto salvo
usando EXCEPT nos dois sentidos. As 815.918 linhas coincidiram, incluindo
397.214 inclusões e as duas versões de 209.352 alterações. Não houve
exclusões nesse intervalo. Os testes automatizados cobrem exclusões.

Gerar o índice de hashes e o bitmap de julho com a extensão C levou 34,01 s.
A recuperação do bitmap removido da cópia temporária levou 2,99 s a partir
do índice compacto. Os dois mapas coincidiram byte a byte com o original.
Essas etapas foram cronometradas separadamente.

## Classificação antes da leitura das empresas

Comparamos a versão anterior, que já usa um único `EXCEPT`, com a versão
que classifica inclusões e exclusões pelo XOR dos dois bitmaps. O diff usa
uma chave nula no lado ausente de cada operação. O plano de execução do
SQLite mostra que `IsNull` desvia de `SeekGE` antes da busca. Assim, as
397.214 inclusões de agosto dispensam a busca na tabela de julho.

O primeiro protótipo lia cada mês em uma passagem separada. Os tempos foram
86,39 s e 18,13 s para a versão anterior, 38,05 s e 28,53 s para o protótipo.
A variação entre a primeira e a última execução mostra a influência do
cache. Descartamos esse protótipo e mantivemos uma única passagem ordenada.

Na segunda rodada, com cache aquecido, a ordem foi anterior, nova, nova,
anterior. Usamos uma cópia de julho e abrimos os dados de agosto apenas
para leitura. O tempo inclui selecionar as chaves, buscar as linhas e gravar
o diff de empresas em memória. Exclui construir índices e conferir o resultado.

| Versão | Primeira execução (s) | Segunda execução (s) | Média (s) |
|---|---:|---:|---:|
| Consulta aos dois meses para cada chave | 15,160 | 13,104 | 14,132 |
| Uma passagem com classificação prévia | 13,570 | 13,311 | 13,440 |

A média diminuiu 4,9%. A execução individual mais rápida foi da versão
anterior. Com duas medições por versão e tempos sobrepostos, o ganho de
tempo é incerto. Nas duas rodadas, todas as execuções devolveram as mesmas
815.918 linhas do diff salvo. Conferimos todas as colunas com `EXCEPT`
nos dois sentidos depois de cada execução.

## Contagem das dez tabelas de agosto

Em uma execução local, a leitura das contagens nos dez índices com
verificação da assinatura de cada origem levou 0,107 s. Em seguida,
`SELECT count(*)` nas dez tabelas originais levou 67,199 s. As dez
contagens coincidiram, inclusive as 23.117.423 ocorrências de sócios.
Os testes automatizados também rodaram durante parte da leitura direta.
O tempo depende do cache e da carga do SSD.

A medição cobre apenas a etapa de contagem com índices já disponíveis.
A validação mensal continua conferindo amostras dos CSVs, esquema, auditoria
e integridade SQLite. Se a assinatura divergir ou o índice estiver ausente,
a validação conta diretamente as linhas da tabela. A verificação manual
padrão e a opção `--full` também fazem a contagem direta.
