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
