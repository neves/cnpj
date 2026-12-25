## Estrutura de Arquivos e Pastas

- tmp/zips: arquivos baixados compactados
- tmp/zips/csv: csv extraídos dos zips
- tmp/zips/csv/(*.jsonl): csv convertido para json lines
- docs/cnpj-metadados.pdf: Layout dos dados nos csv

## Categorias de Dados

- Cnaes
- Empresas
- Estabelecimentos
- Motivos
- Municipios
- Naturezas
- Paises
- Qualificacoes
- Simples
- Socios

## Observações sobre os dados

- `tmp/zips/2024-12` é considerado completo. O arquivo `Estabelecimentos3.zip` disponível nessa pasta contém dados de outubro (`D41012`), foi ignorado por estar incorreto e não existe uma partição 3 válida de dezembro para substituí-lo. A ausência dessa partição é intencional.
- Em todo o projeto, aceite apenas CNPJs com raiz e ordem do estabelecimento
  inteiramente numéricas. Ignore registros com letras na raiz ou na ordem
  em importações, consultas, diffs, exportações, publicações, métricas e
  experimentos. Na competência 2026-12, isso exclui
  `00.000.000/E08G-12` e deixa 74.791.845 estabelecimentos no recorte.

## Carga de estabelecimentos

- Preserve o staging e a inserção final ordenada pela chave. A carga direta em ordem de ZIP no SSD levou mais de 14 vezes o tempo do staging e foi interrompida no sétimo ZIP. Veja o [benchmark de março de 2025](docs/benchmark-estabelecimentos-2025-03.md).

## Benchmarks de desempenho

- Use o tempo total da execução de referência anterior como limite. Se o tempo decorrido do teste ultrapassar esse limite, interrompa a execução imediatamente e registre o progresso alcançado.

## Prioridades do autocomplete

Ao comparar arquiteturas de consulta e publicação do autocomplete, aplique
esta ordem de prioridade:

1. **Custo zero mensal**, independentemente do volume de consultas.
2. **Uma única requisição HTTP por consulta completa de CNPJ**, inclusive
   com cache frio e para estabelecimentos ativos ou inativos.
3. **Menor cliente possível**, com até 10 KB de JavaScript distribuído.
4. **Menor armazenamento no servidor**, dentro do limite de 10 GB do plano gratuito.
5. **Mesmo formato e cliente compatível até aproximadamente 2032**. Dimensione
   o formato usando o crescimento mensal observado e valide se o mesmo JS
   continuará calculando os endereços e decodificando as atualizações até esse
   horizonte.

No experimento com R2, mantenha cada GET Range abaixo de 10 KB. O cliente
consulta sempre a base corrente, sem configuração de mês e sem manifesto
externo. A publicação mensal substitui a base anterior e remove seus dados.
Se houver um manifesto embutido no JavaScript, limite-o a 2 KB. No cenário
de 24 pacotes, a meta é manter cada arquivo na faixa de 200 MB.
