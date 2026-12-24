import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A ordem 0001 pode não existir. Só as raízes presentes entram na diferença.
export function separarBitmaps(dir: string) {
  const todas = readFileSync(join(dir, "cnpj.bitmap"));
  const ativas = readFileSync(join(dir, "cnpj-ativas.bitmap"));
  if (todas.length !== 12_500_000 || todas.length !== ativas.length)
    throw Error("Tamanho de bitmap inválido");
  for (let i = 0; i < todas.length; i++) {
    if (ativas[i] & ~todas[i]) throw Error("Raiz ativa ausente no índice completo");
    todas[i] ^= ativas[i];
  }
  const filiais = readFileSync(join(dir, "filiais.bin"));
  const ativasFiliais = readFileSync(join(dir, "filiais-ativas.bin"));
  const inativas = separarFiliais(filiais, ativasFiliais);
  writeFileSync(join(dir, "ativas-filiais.bin"), ativasFiliais);
  writeFileSync(join(dir, "inativas-filiais.bin"), inativas);
  writeFileSync(join(dir, "ativas.bitmap"), ativas);
  writeFileSync(join(dir, "inativas.bitmap"), todas);
}

// Cada prefixo tem uma lista ordenada de sufixos de três bytes.
export function separarFiliais(todas: Buffer, ativas: Buffer) {
  const inicio = 100001 * 4;
  const resultado = Buffer.alloc(todas.length);
  let i = inicio, j = inicio, pos = inicio;
  resultado.writeUInt32LE(pos, 0);
  for (const dados of [todas, ativas]) {
    if (dados.readUInt32LE(0) !== inicio ||
        dados.readUInt32LE(inicio - 4) !== dados.length)
      throw Error("Diretório de filiais inválido");
  }
  for (let offset = 4; offset < inicio; offset += 4) {
    const fim = todas.readUInt32LE(offset);
    const limite = ativas.readUInt32LE(offset);
    if (fim < i || limite < j || (fim - i) % 3 || (limite - j) % 3)
      throw Error("Intervalo de filiais inválido");
    for (; i < fim; i += 3) {
      const valor = todas.readUIntLE(i, 3);
      if (j < limite && valor === ativas.readUIntLE(j, 3)) j += 3;
      else pos = resultado.writeUIntLE(valor, pos, 3);
    }
    if (j !== limite) throw Error("Filial ativa ausente no índice completo");
    resultado.writeUInt32LE(pos, offset);
  }
  return resultado.subarray(0, pos);
}

if (import.meta.main) separarBitmaps(process.argv[2]);
