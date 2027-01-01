"""Executar na raiz do projeto. Compara processos novos com a base no WD."""
import json
import os
import re
import shutil
import statistics
import subprocess
import tempfile
import time
from collections import defaultdict
from pathlib import Path

BASE = Path("data/cnpjs.bin")
RUST = Path("lab/cnpj-rust/target/release/cnpj")
BUN = Path("tmp/bench-cnpj/cnpj")
CNPJ = "11222333000181"


def consulta(exe, cnpj):
    inicio = time.perf_counter_ns()
    p = subprocess.run([exe, cnpj], capture_output=True, text=True)
    ms = (time.perf_counter_ns() - inicio) / 1e6
    if p.returncode == 2:
        assert p.stderr.strip() == "CNPJ inválido"
        return ms, (2, None)
    assert p.returncode in (0, 1), p.stderr
    # O console do Bun imprime chaves sem aspas e vírgula final.
    texto = re.sub(r'(?m)^  (\w+):', r'"\1":', p.stdout)
    dados = json.loads(re.sub(r',\s*}', '}', texto))
    dados.pop("micros")
    return ms, (p.returncode, dados)


def com_dv(chave):
    s = f"{chave:012d}"
    for _ in range(2):
        resto = sum(int(d) * (2 + i % 8) for i, d in enumerate(reversed(s))) % 11
        s += str(0 if resto < 2 else 11 - resto)
    return s


def validar():
    for s, status in [(CNPJ, 0), ("00.000.000/0001-91", 0),
                      (com_dv(999999999999), 1), ("11222333000182", 2),
                      ("00.000.000/E08G-12", 2), ("A1222333000181", 2)]:
        esperado = consulta(BUN, s)[1]
        assert esperado[0] == status and consulta(RUST, s)[1] == esperado, s
    with BASE.open("rb") as f:
        assert f.read(4) == b"CNPJ"
        base = 8 + 4 * (int.from_bytes(f.read(4), "big") + 2)
        n = (BASE.stat().st_size - base) // 20
        for k in range(51):
            i = k * (n - 1) // 50
            f.seek(base + i * 20)
            s = com_dv(int.from_bytes(f.read(5), "big"))
            esperado = consulta(BUN, s)[1]
            assert esperado[1]["indice"] == i and consulta(RUST, s)[1] == esperado, i


def medir(tmp):
    tempos = defaultdict(list)
    esperado = consulta(BUN, CNPJ)[1]
    apps = {}
    for nome, exe in [("Rust", RUST), ("Bun", BUN)]:
        copia = tmp / nome
        shutil.copy(exe, copia)
        print(nome, exe.stat().st_size, "bytes")
        for p in [exe, copia]:
            with p.open("rb") as f:
                os.fsync(f.fileno())
        apps[nome] = [("WD", exe), ("NT", copia)]
    for i in range(10):
        for nome in list(apps)[::(-1)**(i // 2)]:
            for disco, exe in apps[nome][::(-1)**i]:
                for p in [exe, BASE]:
                    with p.open("rb") as f:
                        os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
                pages = subprocess.check_output(["fincore", "-n", "-o", "PAGES", exe, BASE])
                assert pages.split() == [b"0", b"0"], pages
                for modo in ["frio", "quente"]:
                    ms, resultado = consulta(exe, CNPJ)
                    assert resultado == esperado
                    tempos[disco, nome, modo].append(ms)
    for k, v in sorted(tempos.items()):
        print(*k, *(round(fn(v), 3) for fn in (min, statistics.median, max)))


if __name__ == "__main__":
    os.environ.pop("CNPJ_BIN", None)
    validar()
    with tempfile.TemporaryDirectory(dir=Path.home()) as tmp:
        medir(Path(tmp))
