# Consulta de CNPJ em Rust

Execute na raiz do projeto em Linux. O CLI lê o índice e os registros com
leituras posicionadas. O caminho padrão de data/cnpjs.bin fica embutido
na compilação. Defina CNPJ_BIN para apontar a outra cópia da base.
A saída é JSON. Os códigos de saída são 0 para encontrado, 1 para ausente
ou erro de leitura e 2 para entrada inválida. Erros vão para stderr.

```sh
mise x rust@stable -- cargo build --locked --release --manifest-path lab/cnpj-rust/Cargo.toml
lab/cnpj-rust/target/release/cnpj 11222333000181
```

## Comparação com Bun 1.5.0

```sh
mkdir -p tmp/bench-cnpj
bun build --compile --aot --trim --define "import.meta.dir=\"$PWD/mise-tasks/cnpjs\"" mise-tasks/cnpjs/buscar-bin.ts --outfile tmp/bench-cnpj/cnpj
python3 lab/cnpj-rust/benchmark.py
```

O teste pressupõe o projeto no WD e a home no NT-256. Valida 57 casos,
ignorando apenas micros. Mede dez processos por cenário para o mesmo CNPJ.
Imprime mínimo, mediana e máximo em ms, incluindo abertura, busca, saída
e encerramento. O cache frio abrange o executável e a base, verificados
com fincore. Bibliotecas compartilhadas e caches internos do SSD podem
continuar aquecidos. A coluna micros do Rust inclui a leitura do cabeçalho,
enquanto o Bun inicia a contagem depois dela.
