// Compara o acesso aleatório (inclusive o último bloco parcial) com C102.
import { deepStrictEqual } from "node:assert/strict";
import { abrirCompacto } from "./compacto";
import { abrirHuffman, caminhoHuffman } from "./huffman";
const m = Bun.mmap(caminhoHuffman(Bun.argv[2]), { shared: false });
const c = abrirCompacto(),
  h = abrirHuffman(Buffer.from(m.buffer, m.byteOffset, m.byteLength));
const b = Bun.mmap("data/cnpjs.bin", { shared: false });
const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
function comparar(i: number) {
  const p = i * 20;
  const chave = b[p]! * 2 ** 32 + v.getUint32(p + 1);
  deepStrictEqual(h.consultar(chave), c.consultar(chave));
}
let seed = 202612;
for (let i = 0; i < 10000; i++) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  comparar(Math.floor((seed / 2 ** 32) * h.n));
}
for (let i = 0; i < 64; i++) {
  comparar(i);
  comparar(h.n - 1 - i);
}
for (const k of [0, 999999999999]) deepStrictEqual(h.consultar(k), null);
console.log("10.128 consultas existentes e duas ausências conferidas");
