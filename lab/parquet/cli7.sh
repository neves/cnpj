#!/usr/bin/env bash
set -euo pipefail
# Executar no diretório com o ZIP, duckdb e clickhouse.
tool=$1
mode=$2
out=$tool-$mode.parquet
test ! -e "$out"
names='cnpj_basico cnpj_ordem cnpj_dv identificador_matriz_filial nome_fantasia situacao_cadastral data_situacao_cadastral motivo_situacao_cadastral nome_cidade_exterior pais data_inicio_atividade cnae_fiscal_principal cnae_fiscal_secundaria tipo_logradouro logradouro numero complemento bairro cep uf municipio ddd_1 telefone_1 ddd_2 telefone_2 ddd_fax fax correio_eletronico situacao_especial data_situacao_especial'
order=''
if [[ $mode == sorted ]]; then order='ORDER BY cnpj_basico,cnpj_ordem,cnpj_dv'; fi
csv() { unzip -p Estabelecimentos7.zip | iconv -f ISO-8859-1 -t UTF-8; }
case $tool in
duckdb)
  cols=$(printf "'%s':'VARCHAR'," $names)
  csv | ./duckdb -no-agent -bail -c "SET threads=${THREADS:-4}; SET memory_limit='3200MB';
    COPY (SELECT * FROM read_csv('/dev/stdin',auto_detect=false,header=false,delim=';',quote='\"',escape='\"',columns={${cols%,}},nullstr='__NULL_PQ_9035__',parallel=false)
      WHERE regexp_full_match(cnpj_basico,'[0-9]{8}') AND regexp_full_match(cnpj_ordem,'[0-9]{4}') $order)
    TO '$out' (FORMAT parquet,COMPRESSION zstd,COMPRESSION_LEVEL 5,ROW_GROUP_SIZE 131072);"
  ;;
clickhouse)
  cols=$(printf '%s String,' $names)
  csv | ./clickhouse local --structure "${cols%,}" --input-format CSV --format_csv_delimiter=';' --input_format_csv_detect_header=0 --max_threads=4 --max_memory_usage=3200000000 --max_bytes_before_external_sort=1800000000 --output_format_parquet_row_group_size=131072 --output_format_parquet_compression_method=zstd --output_format_parquet_write_bloom_filter=0 -q "SELECT * FROM table WHERE match(cnpj_basico,'^[0-9]{8}$') AND match(cnpj_ordem,'^[0-9]{4}$') $order FORMAT Parquet" >"$out"
  ;;
*) exit 2;;
esac
stat -c '%n %s bytes' "$out"
