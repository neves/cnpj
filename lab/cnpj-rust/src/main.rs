use chrono::{Days, NaiveDate};
use serde_json::{Value, json};
use std::{
    env,
    fs::File,
    io::{self, ErrorKind},
    os::unix::fs::FileExt,
    process::ExitCode,
    time::Instant,
};

const BASE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../data/cnpjs.bin");
const TAM: u64 = 20;
fn validar(s: &str) -> Option<u64> {
    let mut nums = Vec::new();
    let modelo = match s.len() {
        14 => "##############",
        18 => "##.###.###/####-##",
        _ => return None,
    };
    for (b, m) in s.bytes().zip(modelo.bytes()) {
        if m == b'#' && b.is_ascii_digit() {
            nums.push(u64::from(b - b'0'))
        } else if m == b'#' || m != b {
            return None;
        }
    }
    for n in [12, 13] {
        let soma: u64 = nums[..n]
            .iter()
            .rev()
            .enumerate()
            .map(|(i, d)| d * (2 + i as u64 % 8))
            .sum();
        if nums[n] != (11 - soma % 11) % 11 % 10 {
            return None;
        }
    }
    Some(nums[..12].iter().fold(0, |v, d| v * 10 + d))
}

fn invalido() -> io::Error {
    io::Error::new(ErrorKind::InvalidData, "Base CNPJ inválida")
}

fn ler<const N: usize>(f: &File, pos: u64) -> io::Result<[u8; N]> {
    let mut b = [0; N];
    f.read_exact_at(&mut b, pos)?;
    Ok(b)
}

fn numero(b: &[u8]) -> u64 {
    b.iter().fold(0, |v, &d| v * 256 + u64::from(d))
}

fn buscar(f: &File, chave: u64) -> io::Result<Option<(u64, [u8; 20])>> {
    let h = ler::<8>(f, 0)?;
    let max = numero(&h[4..]);
    let base = 8 + 4 * (max + 2);
    let bytes = f.metadata()?.len().checked_sub(base).ok_or_else(invalido)?;
    if &h[..4] != b"CNPJ" || max > 999999999999 >> 16 || !bytes.is_multiple_of(TAM) {
        return Err(invalido());
    }
    let p = chave >> 16;
    if p > max {
        return Ok(None);
    }
    let limites = ler::<8>(f, 8 + 4 * p)?;
    let mut ini = numero(&limites[..4]);
    let mut fim = numero(&limites[4..]);
    if ini > fim || fim > bytes / TAM {
        return Err(invalido());
    }
    while ini < fim {
        let i = (ini + fim) / 2;
        let r = ler::<20>(f, base + i * TAM)?;
        match numero(&r[..5]).cmp(&chave) {
            std::cmp::Ordering::Less => ini = i + 1,
            std::cmp::Ordering::Greater => fim = i,
            std::cmp::Ordering::Equal => return Ok(Some((i, r))),
        }
    }
    Ok(None)
}

fn data(b: &[u8]) -> Option<String> {
    let n = numero(b);
    (n != 65535).then(|| (NaiveDate::from_ymd_opt(1890, 1, 1).unwrap() + Days::new(n)).to_string())
}

fn campos(i: u64, r: [u8; 20]) -> io::Result<Value> {
    let dict: Value = serde_json::from_str(include_str!("../../../lib/cnpjs/dicionarios.json"))?;
    let codigo = |nome: &str, k: usize| dict[nome][k].as_u64().ok_or_else(invalido);
    let b = r[7];
    let cep = numero(&r[8..12]) & 0x7ffffff;
    let cnae = usize::from(r[8] >> 3) * 64 + usize::from(r[12] >> 2);
    let tel = numero(&r[12..17]) & 0x3ffffffff;
    let telefone = if tel == 0 {
        None
    } else {
        let n = (tel - 1) / 2;
        Some(format!(
            "{}{}{:08}",
            codigo("ddds", (n / 100000000) as usize)?,
            if tel.is_multiple_of(2) { "9" } else { "" },
            n % 100000000
        ))
    };
    let atividade = if cnae == 0 {
        None
    } else {
        Some(format!("{:07}", codigo("cnaes", cnae - 1)?))
    };
    let natureza = if r[17] == 0 {
        None
    } else {
        Some(format!(
            "{:04}",
            codigo("naturezas", usize::from(r[17] - 1))?
        ))
    };
    let situacao = ["01", "02", "03", "04", "08", "00"]
        .get((b & 7) as usize)
        .ok_or_else(invalido)?;
    let porte = ["00", "01", "03", "05"][usize::from((b >> 4) & 3)];
    Ok(json!({
        "encontrado": true,
        "indice": i,
        "dataAbertura": data(&r[5..7]),
        "situacaoCadastral": situacao,
        "matrizFilial": if b & 8 == 0 { "matriz" } else { "filial" },
        "porteEmpresa": porte,
        "optanteSimples": b & 64 != 0,
        "optanteMei": b & 128 != 0,
        "cep": (cep != 0x7ffffff).then(|| format!("{cep:08}")),
        "cnaePrincipal": atividade,
        "telefone": telefone,
        "naturezaJuridica": natureza,
        "dataSituacaoCadastral": data(&r[18..])
    }))
}

fn main() -> io::Result<ExitCode> {
    let Some(chave) = env::args().nth(1).as_deref().and_then(validar) else {
        eprintln!("CNPJ inválido");
        return Ok(ExitCode::from(2));
    };
    let f = File::open(env::var_os("CNPJ_BIN").unwrap_or_else(|| BASE.into()))?;
    let t = Instant::now();
    let resultado = buscar(&f, chave)?;
    let micros = t.elapsed().as_secs_f64() * 1e6;
    let (mut out, exit) = match resultado {
        Some((i, r)) => (campos(i, r)?, ExitCode::SUCCESS),
        None => (json!({"encontrado":false,"indice":-1}), ExitCode::FAILURE),
    };
    out["micros"] = json!(micros);
    println!("{out}");
    Ok(exit)
}
