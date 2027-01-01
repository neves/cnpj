use arrow_array::{Array, Int32Array, StringArray};
use parquet::arrow::{arrow_reader::ParquetRecordBatchReaderBuilder, ProjectionMask};
use rusqlite::{types::ValueRef, Connection, OpenFlags};
use std::{env, fs::File, time::Instant};

const FIELDS: [&str; 10] = [
    "cnpj_basico",
    "cnpj_ordem",
    "identificador_matriz_filial",
    "situacao_cadastral",
    "data_situacao_cadastral",
    "data_inicio_atividade",
    "cnae_fiscal_principal",
    "cep",
    "ddd_1",
    "telefone_1",
];

#[derive(Default)]
struct Check {
    count: u64,
    key: u64,
    sum: u64,
}
impl Check {
    fn row(&mut self, root: u64, branch: u64) {
        assert!(root < 100000000 && branch < 10000);
        let k = root * 10000 + branch;
        assert!(self.count == 0 || k > self.key);
        self.key = k;
        self.count += 1;
        self.sum = self.sum.wrapping_mul(31).wrapping_add(k);
        if self.count % 1_000_000 == 0 {
            eprintln!("{}", self.count);
        }
    }
    fn field(&mut self, v: Option<&[u8]>) {
        self.sum = self.sum.wrapping_mul(31).wrapping_add(v.map_or(0, |b| {
            b.iter()
                .fold(1u64, |h, x| h.wrapping_mul(31).wrapping_add(*x as u64))
        }));
    }
}
fn main() {
    let args: Vec<_> = env::args().collect();
    let path = &args[1];
    let width: usize = args[2].parse().unwrap();
    assert!(matches!(width, 2 | 10));
    let limit: u64 = args[3].parse().unwrap();
    let start = Instant::now();
    let mut c = Check::default();
    if path.ends_with(".parquet") {
        let b = ParquetRecordBatchReaderBuilder::try_new(File::open(path).unwrap()).unwrap();
        let mask = ProjectionMask::roots(
            b.parquet_schema(),
            FIELDS[..width]
                .iter()
                .map(|name| b.schema().index_of(name).unwrap()),
        );
        let reader = b
            .with_projection(mask)
            .with_batch_size(32768)
            .with_limit(limit as usize)
            .build()
            .unwrap();
        for batch in reader {
            let batch = batch.unwrap();
            let arrays = batch.columns();
            let num = |i: usize| arrays[i].as_any().downcast_ref::<Int32Array>().unwrap();
            let (root, branch) = (num(0), num(1));
            assert_eq!(root.null_count() + branch.null_count(), 0);
            let texts: Vec<_> = arrays[2..]
                .iter()
                .map(|a| a.as_any().downcast_ref::<StringArray>().unwrap())
                .collect();
            for i in 0..batch.num_rows() {
                c.row(root.value(i) as u64, branch.value(i) as u64);
                for a in &texts {
                    c.field(a.is_valid(i).then(|| a.value(i).as_bytes()));
                }
            }
        }
    } else {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let mut stmt=db.prepare(&format!("SELECT {} FROM estabelecimentos WHERE typeof(cnpj_basico)='integer' AND cnpj_basico BETWEEN 0 AND 99999999 AND typeof(cnpj_ordem)='integer' AND cnpj_ordem BETWEEN 0 AND 9999 ORDER BY cnpj_basico,cnpj_ordem LIMIT {limit}", FIELDS[..width].join(","))).unwrap();
        let mut rows = stmt.query([]).unwrap();
        while let Some(row) = rows.next().unwrap() {
            c.row(
                row.get::<_, i64>(0).unwrap() as u64,
                row.get::<_, i64>(1).unwrap() as u64,
            );
            for i in 2..width {
                match row.get_ref(i).unwrap() {
                    ValueRef::Integer(n) => c.field(Some(n.to_string().as_bytes())),
                    ValueRef::Text(t) => c.field(Some(t)),
                    ValueRef::Null => c.field(None),
                    _ => panic!("unexpected SQLite type"),
                }
            }
        }
    }
    println!(
        "{path} {width} {} {:.3}s {:016x}",
        c.count,
        start.elapsed().as_secs_f64(),
        c.sum
    );
}
