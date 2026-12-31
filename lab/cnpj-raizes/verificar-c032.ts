import { abrirHuffman, caminhoHuffman } from "./huffman";
function arquivo(nome: string) {
  const b = Bun.mmap(nome, { shared: false });
  return Buffer.from(b.buffer, b.byteOffset, b.byteLength);
}
const c = abrirHuffman(arquivo(caminhoHuffman("c032")));
const src = arquivo("data/cnpjs.bin");
const chave = (i: number) => src.readUIntBE(i * 20, 5);
let ausentes = 0;
function falta(k: number) {
  if (c.consultar(k) !== null) throw Error("Falso positivo " + k);
  ausentes++;
}
// Verifica os dois lados de cada lacuna amostrada e acessos sem ordem sequencial.
for (let i = c.n - 1; i >= 0; i -= 997) {
  const k = chave(i);
  if (c.consultar(k)?.indice !== i) throw Error("Posição incorreta " + i);
  if (i === 0 || chave(i - 1) < k - 1) falta(k - 1);
  if (i + 1 === c.n || chave(i + 1) > k + 1) falta(k + 1);
}
for (const k of [0, 999999999999, -1, 1e12, NaN]) falta(k);
console.log({ ausentes });
