# ADR 0001 — Identificar estabelecimentos pelo CNPJ completo

**Aceita em 12 de dezembro de 2026**

## Decisão

Usamos `PRIMARY KEY (cnpj_basico, cnpj_ordem, cnpj_dv)` na tabela
`estabelecimentos`, com `WITHOUT ROWID`. A importação, a auditoria de
duplicatas, o índice de hashes e o diff mensal usam os mesmos três campos
para identificar um estabelecimento.

## Motivação

A raiz identifica a empresa. A ordem distingue seus estabelecimentos.
Os dois dígitos verificadores completam o CNPJ publicado pela Receita.
Para um CNPJ válido, os dígitos verificadores podem ser calculados a partir
dos primeiros 12 caracteres.

O diff precisa de uma chave estável e única para associar versões. A escolha
dos três campos define **o que consideramos a mesma entidade**. Queremos
registrar a entrada e a saída de cada CNPJ completo publicado. Se os
dígitos verificadores mudarem entre competências, a fonte por si só não
confirma que se trata de uma correção do mesmo cadastro.

## Consequências

- Na mesma competência, dois CNPJs que diferem apenas nos dígitos
  verificadores podem coexistir. A chave impõe unicidade, sem validar o
  cálculo dos dígitos. Para um mesmo CNPJ completo, a importação mantém
  a primeira cópia idêntica, audita as demais e interrompe a reconstrução
  se encontrar valores divergentes. Com uma competência de referência
  aprovada, a transformação mantém a única linha diferente da referência
  quando todas as demais coincidem com ela. Quando todas as linhas diferem
  da referência, uma regra opcional mantém a linha com a maior data de
  situação cadastral quando todas as datas estão preenchidas e há uma
  única linha com essa data. O manifesto identifica a regra de cada
  remoção aprovada. Outra opção combina linhas com a mesma data de
  situação cadastral, comparando cada campo com a referência. Valores
  divergentes para o mesmo campo interrompem a carga. O manifesto guarda
  a referência, as linhas de origem e o resultado da combinação.
- Entre competências, uma troca de dígitos verificadores gera uma exclusão
  (`evento = 0`) e uma inclusão (`evento = 1`). Quando a chave se mantém e
  os demais dados mudam, o diff grava as versões anterior e nova
  (`evento = 2` e `evento = 3`) com o mesmo `mudanca_id` dentro da chave.
- O índice de hashes usa a chave completa e calcula o hash dos outros 27
  campos. O diff consulta a tabela de origem pela chave das linhas candidatas.
  O bitmap da empresa cobre apenas a raiz e não distingue filiais.
- Com `WITHOUT ROWID`, a própria tabela fica ordenada pela chave. Consultas
  por raiz ou por raiz e ordem aproveitam o prefixo da chave. Retirar
  `cnpj_dv` da chave ainda exigiria armazenar o campo na linha. Uma eventual
  economia nos índices auxiliares precisaria ser medida.

## Evidência

Verificamos as competências após a remoção de cópias idênticas. A consulta
de maio usou a tabela reconstruída. As demais usaram os índices de hashes,
após conferir a assinatura de cada arquivo de origem.

| Competência | Estabelecimentos | Pares raiz e ordem com mais de um DV |
| --- | ---: | ---: |
| 2023-05 | 56.520.622 | 0 |
| 2023-06 | 56.832.348 | 0 |
| 2023-07 | 57.156.640 | 0 |
| 2023-08 | 57.566.793 | 0 |

A consulta abaixo conta esses pares em cada base. Como a chave completa
já é única, mais de uma linha no grupo implica DVs diferentes.

```sql
SELECT count(*) AS pares_com_varios_dvs
FROM (
  SELECT cnpj_basico, cnpj_ordem
  FROM estabelecimentos
  GROUP BY cnpj_basico, cnpj_ordem
  HAVING count(*) > 1
);
```

Nos três diffs consecutivos, de maio a agosto de 2023, também encontramos
zero trocas de DV para a mesma raiz e ordem. Para reproduzir a verificação,
execute a consulta em cada `diff.sqlite`.

```sql
SELECT count(*) AS trocas_de_dv
FROM estabelecimentos AS a
JOIN estabelecimentos AS b USING (cnpj_basico, cnpj_ordem)
WHERE a.evento = 0 AND b.evento = 1
  AND a.cnpj_dv IS NOT b.cnpj_dv;
```

## Alternativa considerada

A chave `(cnpj_basico, cnpj_ordem)` produziria o mesmo resultado no período
verificado. Ela passaria a tratar uma troca de DV como alteração e exigiria
uma regra para resolver DVs divergentes na mesma competência.

Vale rever a decisão se o objetivo passar a ser acompanhar correções de DV
como continuidade do cadastro. A mudança exigiria incluir `cnpj_dv` no hash,
atualizar as chaves da importação, da auditoria, do validador e do diff,
reconstruir as tabelas e invalidar os índices de hashes e os diffs afetados.
