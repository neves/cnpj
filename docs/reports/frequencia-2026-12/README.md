# Alterações mensais no CNPJ de maio de 2023 a dezembro de 2026

Em 2026, a base registrou proporcionalmente mais alterações de razão social do que de e-mail ou telefone principal. O endereço, considerado em conjunto, mudou com mais frequência que os três. A razão social pertence à empresa, enquanto os demais campos pertencem a cada estabelecimento. Esses números medem o que a Receita publicou. Não permitem saber se o contato ainda funciona.

## Campos para preenchimento automático

Taxas mensais ponderadas de 2026. A coluna de ativos exige situação 02 nos dois meses. A coluna de preenchidos considera apenas trocas ou remoções de valores existentes no mês anterior. A última coluna mostra se havia algum valor em dezembro de 2026, sem avaliar sua qualidade.

| Campo | Alterações em 2026 | Todos | Ativos | Já preenchidos | Presença em dez/26 |
|---|---:|---:|---:|---:|---:|
| Endereço | 2.143.152 | 0,249% | 0,489% | 0,249% | 100,00% |
| Razão social | 1.535.466 | 0,187% | — | 0,187% | 100,00% |
| CEP | 1.312.613 | 0,153% | 0,369% | 0,153% | 99,77% |
| E-mail | 1.168.525 | 0,136% | 0,325% | 0,168% | 70,85% |
| Telefone com DDD | 1.098.178 | 0,128% | 0,291% | 0,137% | 83,61% |
| Nome fantasia | 424.779 | 0,049% | 0,124% | 0,069% | 35,92% |
| Conjunto do estabelecimento¹ | 3.151.413 | 0,367% | 0,770% | 0,367% | 100,00% |

¹ Nome fantasia, endereço, dois telefones com DDD e e-mail. Cada estabelecimento conta uma vez por comparação mesmo que vários campos mudem. Entre os ativos, isso equivale a aproximadamente 77 alterações por 10 mil estabelecimentos por mês.

**Nome fantasia.** Apenas 35,92% dos estabelecimentos tinham o campo preenchido em dezembro de 2026. A mediana histórica foi de 0,055% ao mês. Quatro transições concentram 15.260.515 das 16.817.245 mudanças observadas (90,74%). Em dezembro de 2023 e janeiro de 2024, houve 10.608.258 e 1.536.876 remoções, respectivamente. Em abril de 2025, houve 1.521.143 remoções e, em maio, 1.512.756 preenchimentos. Os totais não demonstram que foram os mesmos CNPJs nem explicam o motivo.

**Endereço.** Julho de 2026 teve 570.075 alterações de endereço, das quais 378.770 incluíram um bairro antes vazio. Uma alteração no endereço cadastrado pode ser apenas um cadastro completado.

**Para o formulário**, use o CNPJ completo para selecionar o estabelecimento. Preencha a razão social a partir da raiz e deixe o nome fantasia opcional. Mostre endereço e contatos como sugestões editáveis. Se o sistema já tem um contato confirmado pelo cliente, preserve-o até nova confirmação.

## O efeito do MEI na razão social

Das 5.596.548 alterações de razão social, 3.640.814 (65,05%) envolveram uma raiz com opção pelo MEI em pelo menos uma das duas competências. Esse grupo respondeu por 26,23% das comparações. A classificação usa a situação publicada em cada mês. Uma empresa pode mudar de grupo ao longo da série.

| Situação nas duas competências | Comparações | Alterações | Taxa mensal |
|---|---:|---:|---:|
| MEI em ambas | 685.554.115 | 2.949.169 | 0,4302% |
| Entrou ou saiu do MEI | 10.618.240 | 691.645 | 6,5137% |
| Sem opção em ambas, com data de opção ou exclusão em pelo menos uma | 631.441.333 | 825.796 | 0,1308% |
| Sem indicação de MEI nas duas | 1.326.623.953 | 1.129.938 | 0,0852% |

Desde 12 de dezembro de 2022, o padrão de nome empresarial do MEI usa a raiz do CNPJ antes do nome da pessoa. Segundo a [Junta Comercial de Sergipe](https://jucese.se.gov.br/novo-padrao-do-nome-empresarial-do-mei/), quem se inscreveu antes dessa data pode ter o nome atualizado automaticamente ao acessar o formulário de alteração cadastral. Isso permite que a transição apareça ao longo de vários anos.

**Em 2.565.140 alterações (45,83%), o nome da pessoa permaneceu idêntico.** O valor anterior terminava em espaço e 11 dígitos, padrão compatível com o antigo CPF, e o novo começava pela raiz exata do próprio CNPJ no formato `NN.NNN.NNN `. O texto restante precisava ser idêntico, sem remover acentos ou alterar espaços. Desses casos, 99,68% tinham opção pelo MEI em pelo menos um dos meses. Não se validou o CPF nem se inferiu o motivo de uma alteração individual. Outros 319.951 casos apresentaram a mesma troca de identificadores e alguma diferença no texto restante.

Em 2026, 597.544 das 1.535.466 alterações (38,92%) cumpriram o critério estrito. Retirando apenas essas alterações do numerador, a frequência mensal cai de 0,1872% para 0,1144%. O valor ajustado ainda pode incluir correções e outras alterações administrativas.

Outra associação observada no histórico foi a passagem de empresário individual (2135) para sociedade empresária limitada (2062) em 1.008.294 mudanças de nome (18,02%). Essa classificação pode coincidir com as anteriores. Não se devem somar os percentuais.

O [cruzamento mensal](razao-social-mei.csv) apresenta as nove combinações de `mei`, `ex_mei` e `sem_indicio`. O último grupo inclui raízes ausentes da tabela Simples e não prova que a empresa nunca tenha sido MEI. As sete colunas entre `mesmo_nome_novo_formato` e `outros` são mutuamente exclusivas. As duas últimas medem alterações simultâneas de natureza jurídica. O [cálculo](../../../lab/frequencia/mei.cpp) reconstrói o enquadramento mês a mês a partir do estoque de dezembro de 2026. Os totais de comparações e mudanças coincidem com os de razão social nas 43 transições.

## Todos os campos

Os totais e as chaves distintas cobrem todo o histórico válido. As três taxas são mensais. Os grupos se sobrepõem e não devem ser somados. A linha de qualquer campo considera todas as colunas de dados da tabela. Há 55 campos e 9 indicadores agregados.

### Empresas

| Campo | Alterações | Chaves distintas | Histórico | Mediana | 2026 |
|---|---:|---:|---:|---:|---:|
| `razao_social` | 5.596.548 | 5.137.242 | 0,2109% | 0,2018% | 0,1872% |
| `natureza_juridica` | 1.101.032 | 1.087.883 | 0,0415% | 0,0406% | 0,0447% |
| `qualificacao_responsavel` | 1.297.457 | 1.261.102 | 0,0489% | 0,0477% | 0,0527% |
| `capital_social` | 2.370.276 | 2.126.432 | 0,0893% | 0,0906% | 0,0871% |
| `porte_empresa` | 401.976 | 393.822 | 0,0151% | 0,0127% | 0,0133% |
| `ente_federativo_responsavel` | 600 | 581 | <0,0001% | <0,0001% | <0,0001% |
| `qualquer_campo` | 7.225.842 | 6.271.391 | 0,2722% | 0,2618% | 0,2499% |

### Estabelecimentos

| Campo | Alterações | Chaves distintas | Histórico | Mediana | 2026 |
|---|---:|---:|---:|---:|---:|
| `identificador_matriz_filial` | 6.392 | 6.163 | 0,0002% | 0,0002% | 0,0002% |
| `nome_fantasia` | 16.817.245 | 14.647.357 | 0,6324% | 0,0547% | 0,0494% |
| `situacao_cadastral` | 17.474.894 | 14.908.294 | 0,6571% | 0,4380% | 0,7492% |
| `data_situacao_cadastral` | 17.906.603 | 15.277.524 | 0,6734% | 0,4417% | 0,7886% |
| `motivo_situacao_cadastral` | 17.479.000 | 14.911.517 | 0,6573% | 0,4413% | 0,7494% |
| `nome_cidade_exterior` | 3.080 | 3.052 | 0,0001% | <0,0001% | <0,0001% |
| `pais` | 29.598 | 29.571 | 0,0011% | <0,0001% | <0,0001% |
| `data_inicio_atividade` | 3.890 | 3.879 | 0,0001% | 0,0002% | 0,0001% |
| `cnae_fiscal_principal` | 3.817.963 | 3.324.662 | 0,1436% | 0,1216% | 0,1801% |
| `cnae_fiscal_secundaria` | 6.557.341 | 5.193.907 | 0,2466% | 0,2362% | 0,2700% |
| `tipo_logradouro` | 2.072.993 | 1.879.027 | 0,0780% | 0,0786% | 0,0748% |
| `logradouro` | 4.517.144 | 3.926.761 | 0,1699% | 0,1678% | 0,1617% |
| `numero` | 4.756.386 | 4.130.256 | 0,1789% | 0,1767% | 0,1758% |
| `complemento` | 3.472.978 | 3.036.651 | 0,1306% | 0,1284% | 0,1218% |
| `bairro` | 4.120.587 | 3.672.632 | 0,1550% | 0,1408% | 0,1806% |
| `cep` | 4.051.918 | 3.540.726 | 0,1524% | 0,1493% | 0,1528% |
| `uf` | 338.052 | 304.303 | 0,0127% | 0,0125% | 0,0127% |
| `municipio` | 1.274.103 | 1.142.746 | 0,0479% | 0,0467% | 0,0470% |
| `ddd_1` | 737.332 | 704.960 | 0,0277% | 0,0223% | 0,0343% |
| `telefone_1` | 3.349.117 | 3.096.991 | 0,1259% | 0,1146% | 0,1250% |
| `ddd_2` | 774.194 | 746.130 | 0,0291% | 0,0286% | 0,0271% |
| `telefone_2` | 841.547 | 801.252 | 0,0316% | 0,0313% | 0,0290% |
| `ddd_fax` | 106.869 | 104.323 | 0,0040% | 0,0032% | 0,0030% |
| `fax` | 132.709 | 127.151 | 0,0050% | 0,0041% | 0,0037% |
| `correio_eletronico` | 4.164.914 | 3.781.881 | 0,1566% | 0,1554% | 0,1360% |
| `situacao_especial` | 47.151 | 43.432 | 0,0018% | 0,0007% | 0,0008% |
| `data_situacao_especial` | 47.193 | 43.433 | 0,0018% | 0,0007% | 0,0008% |
| `endereco` | 5.945.975 | 5.132.470 | 0,2236% | 0,2071% | 0,2495% |
| `telefone_principal` | 3.396.443 | 3.135.315 | 0,1277% | 0,1163% | 0,1278% |
| `telefones` | 3.676.573 | 3.378.917 | 0,1383% | 0,1281% | 0,1385% |
| `contatos` | 5.464.998 | 4.811.460 | 0,2055% | 0,1955% | 0,1950% |
| `autocomplete` | 24.327.663 | 18.683.401 | 0,9148% | 0,3333% | 0,3668% |
| `qualquer_campo` | 45.428.031 | 28.711.491 | 1,7083% | 0,9673% | 1,3398% |

### Simples e MEI

| Campo | Alterações | Chaves distintas | Histórico | Mediana | 2026 |
|---|---:|---:|---:|---:|---:|
| `opcao_simples` | 14.215.555 | 12.163.006 | 0,7754% | 0,4545% | 0,7805% |
| `data_opcao_simples` | 1.863.775 | 1.555.046 | 0,1017% | 0,0016% | 0,1110% |
| `data_exclusao_simples` | 15.375.554 | 12.927.132 | 0,8387% | 0,4826% | 0,8638% |
| `opcao_mei` | 10.583.430 | 10.124.718 | 0,5773% | 0,4388% | 0,5732% |
| `data_opcao_mei` | 453.533 | 432.615 | 0,0247% | 0,0003% | 0,0348% |
| `data_exclusao_mei` | 11.005.647 | 10.438.102 | 0,6003% | 0,4421% | 0,6328% |
| `qualquer_campo` | 18.495.337 | 13.974.727 | 1,0088% | 0,5420% | 1,0253% |

### Quadro de sócios por raiz

Uma mudança no conjunto de valores pode ocorrer por entrada ou saída de sócios, mesmo que nenhuma pessoa tenha editado seus dados.

| Campo | Alterações | Chaves distintas | Histórico | Mediana | 2026 |
|---|---:|---:|---:|---:|---:|
| `identificador_socio` | 1.611.311 | 1.303.750 | 0,2550% | 0,2456% | 0,2472% |
| `nome_socio` | 3.117.237 | 2.411.620 | 0,4934% | 0,4775% | 0,4788% |
| `cnpj_cpf_socio` | 3.044.536 | 2.312.283 | 0,4819% | 0,3917% | 0,6361% |
| `qualificacao_socio` | 1.801.327 | 1.436.522 | 0,2851% | 0,2731% | 0,2725% |
| `data_entrada_sociedade` | 2.548.443 | 1.963.804 | 0,4033% | 0,3912% | 0,3845% |
| `pais` | 1.593.664 | 1.292.944 | 0,2522% | 0,2426% | 0,2438% |
| `representante_legal` | 1.660.049 | 1.330.065 | 0,2627% | 0,2539% | 0,2556% |
| `nome_representante` | 1.667.334 | 1.335.167 | 0,2639% | 0,2549% | 0,2569% |
| `qualificacao_representante_legal` | 1.666.590 | 1.350.540 | 0,2638% | 0,2548% | 0,2674% |
| `faixa_etaria` | 10.882.089 | 8.140.337 | 1,7223% | 1,6330% | 1,6639% |
| `qualquer_campo` | 12.378.529 | 8.701.717 | 1,9591% | 1,7834% | 2,0815% |

### Descrição por código nas tabelas auxiliares

| Tabela | Alterações | Chaves distintas | Histórico | Mediana | 2026 |
|---|---:|---:|---:|---:|---:|
| `cnaes` | 0 | 0 | 0,0000% | 0,0000% | 0,0000% |
| `motivos` | 1 | 1 | 0,0376% | 0,0000% | 0,0000% |
| `municipios` | 6 | 6 | 0,0025% | 0,0000% | 0,0000% |
| `naturezas` | 69 | 69 | 1,7751% | 0,0000% | 6,3071% |
| `paises` | 0 | 0 | 0,0000% | 0,0000% | 0,0000% |
| `qualificacoes` | 0 | 0 | 0,0000% | 0,0000% | 0,0000% |

## Como ler os números

- **Taxa mensal** é o total de mudanças dividido pela soma de cadastros presentes nos dois meses de cada comparação. O mesmo cadastro pode contribuir em vários meses. A mediana dá o mesmo peso a cada mês. A taxa de 2026 usa as 12 comparações de dezembro de 2025 a dezembro de 2026.
- **Mudança** inclui preenchimento, remoção ou troca do valor. A coluna de preenchidos considera apenas remoções e trocas entre cadastros com valor anterior. A cobertura mede a presença de algum valor na base de dezembro de 2026. O conteúdo pode estar incorreto ou desatualizado.
- **Unidade de análise** é a raiz em Empresas e Simples, o CNPJ completo em Estabelecimentos e o código em cada tabela auxiliar. Chaves identificam os registros. Uma entrada ou saída de chave fica em movimentos, fora da taxa de mudança. Uma alteração de situação cadastral, inclusive baixa, conta se a chave permanece.
- **Ativos** exige situação cadastral 02 nos dois meses. Por construção, a mudança de situação nesse grupo é zero. Esse filtro se aplica exclusivamente a Estabelecimentos.
- **Sócios** usa raízes com pelo menos um sócio nos dois meses. Compara, por campo, a lista ordenada dos valores com suas repetições. A entrada ou saída de um sócio pode mudar vários campos. A linha de qualquer campo considera as linhas inteiras, inclusive trocas de associação entre valores. Não há identificação longitudinal de pessoas.
- **Grupos** contam uma vez por chave e mês se um ou mais componentes mudam. Endereço reúne tipo, logradouro, número, complemento, bairro, CEP, UF, município, cidade no exterior e país. Telefone principal inclui o DDD. Telefones reúne os dois números com DDD. Contatos acrescenta e-mail, sem fax. Autocomplete reúne contatos, endereço e nome fantasia. A razão social fica separada porque pertence à empresa.
- **Cobertura temporal** inclui 44 competências. A ausência conhecida de Estabelecimentos3 em dezembro de 2024 afeta as comparações de novembro para dezembro e de dezembro para janeiro. Elas permanecem marcadas como parciais nos arquivos mensais e entram apenas na reconstrução dos totais. Os resumos usam 41 transições para estabelecimentos e 43 nas demais tabelas.
- **Valores** são comparados como publicados, com equivalência entre nulo e vazio, decodificação de tipos de logradouro compactados e preenchimento dos sete dígitos do CNAE secundário numérico. Diferenças de grafia e formatação restantes contam. Um campo com vários CNAEs é comparado como um único valor.
- **Limite** da análise é o que aparece entre duas versões da Receita. Não se observam mudanças sem atualização na base nem alterações revertidas entre publicações. A taxa mensal não representa a probabilidade de o dado estar correto.

## Arquivos e reprodução

- [campos.csv](campos.csv) contém o resumo, o número de chaves distintas, a decomposição das mudanças, os picos e as taxas por recorte.
- [mensal.csv](mensal.csv) contém as contagens e os denominadores por mês de destino. Células vazias indicam medidas não aplicáveis.
- [movimentos.csv](movimentos.csv) separa entradas, saídas e atualizações. Para sócios, os totais de linhas e os movimentos de raízes ficam em colunas distintas.

As contagens começam nos dez bancos de dezembro de 2026. Para reconstituir o mês anterior, somam-se as exclusões e subtraem-se as inclusões. As diferenças líquidas de preenchimento e atividade permitem reconstruir os demais denominadores. Os eventos pareados são validados pela chave e pelo identificador da mudança.

Na raiz do projeto, use `bash lab/frequencia/run.sh tmp/json-lab-202612 data/diffs docs/reports/frequencia-2026-12`. O [script](../../../lab/frequencia/run.sh) usa Python 3.10+, g++ com C++17 e SQLite com biblioteca de desenvolvimento e utilitário de linha de comando. O primeiro diretório precisa dos dez bancos completos e dos dez arquivos `diff-*-2026-11--2026-12.sqlite`. O segundo precisa dos históricos consolidados até novembro de 2026. As fontes são abertas somente para leitura. Os CSVs não contêm valores individuais.
