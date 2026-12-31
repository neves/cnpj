import { abrirHuffman, caminhoHuffman } from "./huffman";
const m = Bun.mmap(caminhoHuffman("x008"), { shared: false });
const { outros, copia } = abrirHuffman(
  Buffer.from(m.buffer, m.byteOffset, m.byteLength),
).medirExtensao();
await Bun.write("tmp/extensao-bits.bin", outros);
await Bun.write("tmp/extensao-copia.bin", copia);
