import { abrirHuffman } from "./huffman";
const h = abrirHuffman();
const m = Bun.mmap("data/cnpjs.bin", { shared: false });
const folgas = new Uint8Array(Math.ceil(h.n / 8));
h.validar(Buffer.from(m.buffer, m.byteOffset, m.byteLength), folgas);
await Bun.write("tmp/h008-folgas.bin", folgas);
