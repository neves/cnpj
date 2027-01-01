# Experimento com estabelecimentos de dezembro de 2026

Execute na raiz do projeto em Linux, com Bun, Cargo, Python 3.12, uv, unzip e SQLite instalados. Use uma pasta de saída nova a cada execução. A extensão zipfs é comunitária. Os scripts não alteram as bases de produção.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/cnpj-pq-target"
cargo build --release --locked --manifest-path lab/parquet/Cargo.toml
export PYTHONPATH=tmp/pq-lab/pkg
uv pip install --target "$PYTHONPATH" duckdb==2.0.1
python3 -c 'import duckdb; duckdb.sql("INSTALL sqlite; INSTALL encodings; INSTALL zipfs FROM community")'
d=tmp/pq-lab
z=tmp/zips/2026-12/Estabelecimentos7.zip
s=tmp/json-lab-202612/estabelecimentos.sqlite
# Somente se o ZIP ainda não estiver disponível.
mkdir -p "$(dirname "$z")"
test -f "$z" || curl -fSL https://dados-abertos-rf-cnpj.casadosdados.com.br/arquivos/2026-12-13/Estabelecimentos7.zip -o "$z"
unzip -tq "$z"
# A pasta de entrada da tarefa deve conter apenas este ZIP.
CNPJ_LOG=0 python3 lab/parquet/run.py 847 bash mise-tasks/base/importar "$(dirname "$z")" "$d/sqlite7"
export PQ_MEMORY=3200MB # repetir com 1500MB em outra pasta para comparar
for mode in rust pipe zipfs; do
  python3 lab/parquet/run.py 72.394 python3 lab/parquet/zip.py "$mode" "$z" "$d/$mode.parquet"
done
# Para cada saída completa do DuckDB:
python3 lab/parquet/run.py 72.394 python3 lab/parquet/conferir.py "$d/rust.parquet" "$d/pipe.parquet"
# Preparação da base completa já normalizada, separada da importação do ZIP.
python3 lab/parquet/run.py 847 python3 lab/parquet/gerar.py "$s" "$d/est.parquet"
for width in 10 2; do
  for path in "$d/est.parquet" "$s"; do
    python3 lab/parquet/ler.py "$path" "$width" 100000000
  done
done
```

O leitor Rust percorre a chave e, no modo 10, também os bytes dos oito campos restantes de gerar-bin em ordem de schema. O checksum de 64 bits em ordem de leitura serve para detectar divergências no experimento. O teste também exige chaves estritamente crescentes. O terceiro argumento limita linhas para comparar prefixos caso uma leitura seja interrompida. O limite de tempo se aplica ao processo completo. Em caso de interrupção, registre a última marca de um milhão e descarte qualquer saída parcial.

Os protótipos do ZIP armazenam raiz e ordem em INT32 e mantêm os outros campos como texto do CSV. O Parquet completo usa a mesma estrutura física sobre valores já transformados pelo projeto, inclusive códigos de logradouro. Os dois conjuntos não são intercambiáveis. O importador Rust mantém o staging de um ZIP em RAM e rejeita chaves duplicadas. Para o mês inteiro seria preciso limitar o tamanho dos lotes, intercalar partições, aplicar as conversões e resolver conflitos com a competência anterior.

Para reproduzir a comparação adicional dos primeiros dez milhões de registros, passe 10000000 no último argumento de ler.py com largura 10. Os tempos de importação com memória maior foram medidos separadamente, após concluir a preparação da base completa. Se o limite for atingido, o processo pode deixar um arquivo incompleto e temporários de ordenação. Não use esses arquivos em conferências.
