"""Tempo de uma execução do CLI, incluindo stdout e espera pelo processo."""
import json
import os
import time
from pathlib import Path

limite = 37_982_379
seed = 202612
entradas = []
with Path("data/cnpjs.bin").open("rb") as f:
    for _ in range(2048):
        seed = (1664525 * seed + 1013904223) % 2**32
        i = seed * 74791845 // 2**32
        f.seek(i * 20)
        s = f"{int.from_bytes(f.read(5), 'big'):012d}"
        for n in (12, 13):
            r = sum(int(c) * (2 + (n - 1 - j) % 8) for j, c in enumerate(s)) % 11
            s += str(0 if r < 2 else 11 - r)
        entradas.append((s, i))

env = dict(os.environ)
def executar(s, i):
    t = time.monotonic_ns()
    r, w = os.pipe()
    pid = os.posix_spawn("tmp/cnpj", ["tmp/cnpj", s], env,
                         file_actions=[(os.POSIX_SPAWN_DUP2, w, 1)])
    os.close(w)
    with os.fdopen(r, "rb") as pipe:
        resposta = pipe.read()
    status = os.waitpid(pid, 0)[1]
    ns = time.monotonic_ns() - t
    if status or json.loads(resposta)["indice"] != i:
        raise ValueError(s)
    return ns

for par in entradas[:30]:
    executar(*par)
for rodada in range(10):
    valores = []
    inicio = time.monotonic_ns()
    for par in entradas[30+rodada*180:30+(rodada+1)*180]:
        valores.append(executar(*par))
        tempo = time.monotonic_ns() - inicio
        if tempo > limite:
            break
    print(json.dumps(dict(rodada=rodada+1, tempoNs=tempo, feitas=len(valores),
                          interrompido=tempo>limite, consultasNs=valores)))
