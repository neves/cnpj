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

## Carga de estabelecimentos

- Preserve o staging e a inserção final ordenada pela chave. A carga direta em ordem de ZIP no SSD levou mais de 14 vezes o tempo do staging e foi interrompida no sétimo ZIP. Veja o [benchmark de março de 2025](docs/benchmark-estabelecimentos-2025-03.md).

## Benchmarks de desempenho

- Use o tempo total da execução de referência anterior como limite. Se o tempo decorrido do teste ultrapassar esse limite, interrompa a execução imediatamente e registre o progresso alcançado.
