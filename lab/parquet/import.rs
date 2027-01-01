use arrow_array::{builder::StringBuilder, ArrayRef, Int32Array, RecordBatch};
use arrow_schema::{DataType, Field, Schema};
use parquet::{
    arrow::ArrowWriter,
    basic::{Compression, ZstdLevel},
    file::properties::WriterProperties,
};
use std::{
    env,
    fs::File,
    process::{Command, Stdio},
    sync::Arc,
    time::Instant,
};

fn main() {
    let args: Vec<_> = env::args().collect();
    let start = Instant::now();
    let mut child = Command::new("unzip")
        .args(["-p", &args[1]])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut csv = csv::ReaderBuilder::new()
        .has_headers(false)
        .delimiter(b';')
        .from_reader(child.stdout.take().unwrap());
    let mut record = csv::ByteRecord::new();
    // Staging compacto em memória para uma única partição. Guardar tamanhos e bytes Latin-1.
    let mut data = Vec::new();
    let mut index = Vec::new();
    while csv.read_byte_record(&mut record).unwrap() {
        assert_eq!(record.len(), 30);
        if record[0].len() != 8
            || record[1].len() != 4
            || !record[0].iter().chain(&record[1]).all(u8::is_ascii_digit)
        {
            continue;
        }
        let number = |i: usize| {
            std::str::from_utf8(&record[i])
                .unwrap()
                .parse::<i32>()
                .unwrap()
        };
        index.push((number(0), number(1), number(2), data.len()));
        for b in record.iter().skip(2) {
            data.extend_from_slice(&u16::try_from(b.len()).unwrap().to_le_bytes());
            data.extend_from_slice(b);
        }
    }
    assert!(child.wait().unwrap().success());
    eprintln!("staging {} {:?}", index.len(), start.elapsed());
    index.sort_unstable();
    assert!(
        index
            .windows(2)
            .all(|pair| pair[0].0 != pair[1].0 || pair[0].1 != pair[1].1 || pair[0].2 != pair[1].2),
        "duplicata"
    );
    eprintln!("sort {:?}", start.elapsed());
    let fields: Vec<_> = args[3]
        .split_whitespace()
        .enumerate()
        .map(|(i, name)| {
            Field::new(
                name,
                if i < 2 {
                    DataType::Int32
                } else {
                    DataType::Utf8
                },
                true,
            )
        })
        .collect();
    assert_eq!(fields.len(), 30);
    let schema = Arc::new(Schema::new(fields));
    let props = WriterProperties::builder()
        .set_compression(Compression::ZSTD(ZstdLevel::try_new(1).unwrap()))
        .set_max_row_group_size(131072)
        .build();
    let mut writer = ArrowWriter::try_new(
        File::create_new(&args[2]).unwrap(),
        schema.clone(),
        Some(props),
    )
    .unwrap();
    let mut buf = String::new();
    for chunk in index.chunks(32768) {
        let mut arrays: Vec<ArrayRef> = vec![
            Arc::new(Int32Array::from_iter_values(chunk.iter().map(|x| x.0))),
            Arc::new(Int32Array::from_iter_values(chunk.iter().map(|x| x.1))),
        ];
        let mut texts: Vec<_> = (2..30).map(|_| StringBuilder::new()).collect();
        for &(_, _, _, mut off) in chunk {
            for col in &mut texts {
                let len = u16::from_le_bytes([data[off], data[off + 1]]) as usize;
                off += 2;
                let raw = &data[off..off + len];
                if raw.is_ascii() {
                    col.append_value(std::str::from_utf8(raw).unwrap());
                } else {
                    buf.clear();
                    buf.extend(raw.iter().copied().map(char::from));
                    col.append_value(&buf);
                }
                off += len;
            }
        }
        for mut col in texts {
            arrays.push(Arc::new(col.finish()));
        }
        writer
            .write(&RecordBatch::try_new(schema.clone(), arrays).unwrap())
            .unwrap();
    }
    writer.close().unwrap();
    println!("{} {:?}", index.len(), start.elapsed());
}
