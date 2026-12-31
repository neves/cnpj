import { abrirHuffman, caminhoHuffman } from "./huffman";
const m = Bun.mmap(caminhoHuffman("x008"), { shared: false });
const { valores, posicoes, livres } = abrirHuffman(
  Buffer.from(m.buffer, m.byteOffset, m.byteLength),
).extrairNumeros();
const tabela = Buffer.alloc(
  4 + valores.reduce((s, v) => s + 2 + Buffer.byteLength(v), 0),
);
let off = tabela.writeUInt32LE(valores.length);
for (const s of valores) {
  off = tabela.writeUInt16LE(Buffer.byteLength(s), off);
  off += tabela.write(s, off);
}
await Bun.write("tmp/x008-numeros.bin", new Blob([tabela, posicoes, livres]));
console.log({
  registros: posicoes.length,
  blocos: livres.length,
  tabela: tabela.length + valores.length,
});
