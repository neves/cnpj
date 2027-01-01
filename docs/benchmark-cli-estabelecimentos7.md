# Conversão de Estabelecimentos7.zip em Parquet

Partição de dezembro de 2026, 335.913.355 bytes compactados e 4.753.435 registros. O teste começa com o ZIP local em cache e termina ao fechar a saída. Inclui descompactação, leitura, filtro de raiz e ordem numéricas, conversão de Latin-1 em UTF-8 e escrita das 30 colunas de texto. O modo ordenado usa raiz, ordem e DV. O modo sem ordenação é apenas um experimento. O tempo não inclui download, validação ou publicação.

O binário Rust do projeto cnpj-parquet (5795ee3) usa unzip e converte Latin-1 internamente. As ferramentas de linha de comando recebem a saída de unzip e iconv por pipe, sem CSV persistido. Todos usam grupos configurados para 131.072 linhas (o ClickHouse agrupou lotes maiores na prática) e Zstd. Rust e DuckDB usam nível 5. ClickHouse Local 26.8.82.12 usa o nível padrão do escritor Parquet e filtros Bloom desativados. Esta versão não expôs um ajuste de nível para o Parquet nas configurações consultadas. DuckDB CLI 2.0.1 usa leitura CSV serial e limite interno de 3.200 MB. ClickHouse usa até quatro threads e limite de 3.200 MB. O pico RSS é o do maior processo, sem somar os processos do pipe.

## Reprodução

Execute os comandos em uma pasta vazia do SSD com os binários duckdb e clickhouse e uma cópia do ZIP. Ajuste os caminhos locais. A validação usa o pacote Python duckdb 2.0.1. Aqueça o cache com cat antes de cada medição.

```bash
lab=/mnt/ssd/cnpj/lab/parquet
rust=$HOME/.cache/cnpj-pq-target/release/cnpj-parquet
cat Estabelecimentos7.zip >/dev/null
python3 "$lab/run.py" 300 "$rust" Estabelecimentos7.zip
for tool in clickhouse duckdb; do
  for mode in sorted stream; do
    cat Estabelecimentos7.zip >/dev/null
    python3 "$lab/run.py" 300 bash "$lab/cli7.sh" "$tool" "$mode"
  done
done
mv duckdb-stream.parquet duckdb-stream-4.parquet
cat Estabelecimentos7.zip >/dev/null
THREADS=1 python3 "$lab/run.py" 300 bash "$lab/cli7.sh" duckdb stream
python3 "$lab/validar_cli7.py" *-sorted.parquet *-stream*.parquet
```

## Resultados

Uma medição isolada por configuração no Core i3-7100, com 7,6 GiB de RAM. Duas execuções iniciais parcialmente sobrepostas foram excluídas. Os números não são médias nem previsões de tempo para o GitHub Actions.

| Ferramenta | Ordem | Tempo | RSS (MiB) | Bytes |
|---|---|---:|---:|---:|
| ClickHouse Local | CNPJ | 19,259 s | 2.144 | 227.518.334 |
| Rust de produção | CNPJ | 23,270 s | 1.033 | 240.972.779 |
| DuckDB | CNPJ | 32,694 s | 3.261 | 229.674.319 |
| ClickHouse Local | CSV | 13,199 s | 409 | 232.369.767 |
| DuckDB com uma thread | CSV | 27,472 s | 1.221 | 232.867.266 |
| DuckDB com quatro threads | CSV | 46,586 s | 3.071 | 232.867.266 |

No Rust, descompactação e staging levaram 6,732 s, a ordenação do índice levou 0,210 s e a gravação levou 16,257 s. O staging permanece necessário para essa implementação. O DuckDB com quatro threads usou temporários mesmo sem ORDER BY.

## Impacto da ordenação

Para mil raízes distintas amostradas a cada 4.754 linhas no Parquet do Rust, a estatística de mínimo e máximo da raiz deixou em média apenas um grupo candidato por pesquisa nas três saídas ordenadas. Sem ordenar, o ClickHouse deixou 30,986 de 31 grupos e o DuckDB 36,978 de 37. A métrica mede a possibilidade de descartar grupos. Não corresponde a tempo de consulta. Uma leitura integral continua percorrendo todos os grupos.

```sql
WITH roots AS (
  SELECT cnpj_basico FROM read_parquet('Estabelecimentos7.parquet', file_row_number=true)
  WHERE file_row_number % 4754 = 0
), stats AS (
  SELECT * FROM parquet_metadata('*.parquet') WHERE path_in_schema='cnpj_basico'
)
SELECT file_name, count(*) / 1000.0 AS candidatos, count(DISTINCT row_group_id) AS grupos
FROM roots JOIN stats ON cnpj_basico BETWEEN stats_min_value AND stats_max_value
GROUP BY file_name;
```

As cinco saídas das ferramentas prontas coincidiram com o Rust nas 30 colunas dos 4.753.435 registros. As saídas sem ordenação foram ordenadas somente para a conferência, fora do tempo medido. Mantemos o conversor Rust e a ordenação por chave em produção.
