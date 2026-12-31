import { renameSync } from "node:fs";
import { abrirHuffman, caminhoHuffman } from "./huffman";
const caminho = caminhoHuffman("c032"),
  nome = caminho + ".idx";
function mapear(path: string) {
  const m = Bun.mmap(path, { shared: false });
  return Buffer.from(m.buffer, m.byteOffset, m.byteLength);
}
export async function abrirPersistente(gerar = false) {
  const base = mapear(caminho);
  const leitor = abrirHuffman(base, 14);
  const tamanho = 24 + Math.ceil(leitor.n / 32) * 10;
  const b = gerar ? Buffer.alloc(tamanho) : mapear(nome);
  if (b.length !== tamanho) throw Error("Tamanho inválido do índice");
  const pos = new Uint16Array(b.buffer, b.byteOffset + 24, (tamanho - 24) / 2);
  const hash = Bun.hash.xxHash64(base);
  if (gerar) {
    leitor.prepararIndice(pos);
    b.write("C032IDX1");
    b.writeBigUInt64LE(hash, 8);
    b.writeBigUInt64LE(Bun.hash.xxHash64(pos), 16);
    const tmp = nome + "." + process.pid;
    await Bun.write(tmp, b);
    renameSync(tmp, nome);
  } else {
    if (
      b.toString("ascii", 0, 8) !== "C032IDX1" ||
      b.readBigUInt64LE(8) !== hash ||
      b.readBigUInt64LE(16) !== Bun.hash.xxHash64(pos)
    )
      throw Error("Índice desatualizado ou corrompido");
    leitor.usarIndice(pos);
  }
  return leitor;
}
if (import.meta.main) {
  const t = Bun.nanoseconds();
  await abrirPersistente(true);
  console.log({ nome, ms: (Bun.nanoseconds() - t) / 1e6 });
}
