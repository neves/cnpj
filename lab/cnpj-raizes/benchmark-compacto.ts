import { abrirHuffman, caminhoHuffman } from "./huffman";
import { abrirCompacto } from "./compacto";
import { REGISTRO } from "../../lib/cnpjs/binario";
const formato = Bun.argv[3] ?? "compacto";
if (formato !== "compacto" && formato !== "huffman")
  throw Error("Formato desconhecido");

const tamanho = Bun.argv[4] ?? "8";
const arquivo = Bun.mmap(
  formato === "huffman" ? caminhoHuffman(tamanho) : "tmp/cnpjs-compacto.bin",
  { shared: false },
);
const buffer = Buffer.from(
  arquivo.buffer,
  arquivo.byteOffset,
  arquivo.byteLength,
);
const largura = Number(Bun.argv[6] ?? 12);
const comparar = Bun.argv[7] === "indice";
const t0 = Bun.nanoseconds();
const leitor = formato === "huffman" ? abrirHuffman(buffer, largura) : null;
const { buscar, consultar, n } = leitor ?? abrirCompacto(buffer);
const aberturaMs = (Bun.nanoseconds() - t0) / 1e6;
const modo = Bun.argv[2] ?? "posicao";
if (modo !== "posicao" && modo !== "completa")
  throw Error("Use posicao ou completa");
const executar =
  modo === "posicao" ? buscar : (k: number) => consultar(k)?.indice ?? -1;
// Tempo total medido na versão com índice de raízes e registros de 15 bytes.
const limite = 37_982_379;
const total = 100_000;
const dados = Bun.mmap(import.meta.dir + "/../../data/cnpjs.bin", {
  shared: false,
});
if (!dados.length || dados.length % REGISTRO) throw Error("Arquivo inválido");
const quantidade = dados.length / REGISTRO;
const view = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
function chave(i: number) {
  const p = i * REGISTRO;
  return dados[p]! * 2 ** 32 + view.getUint32(p + 1);
}
// Percorre a base antes de medir para validar a ordenação e aquecer o cache.
let anterior = -1;
for (let i = 0; i < quantidade; i++) {
  const atual = chave(i);
  if (atual <= anterior) throw Error("Fora de ordem: " + i);
  anterior = atual;
}
if (quantidade !== n) throw Error("Bases incompatíveis");
let soma = 0;
for (let p = 0; p < arquivo.length; p += 4096) soma += arquivo[p]!;
if (!soma) throw Error("Arquivo vazio");
let seed = 202612;
const indices = Uint32Array.from({ length: total }, () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * quantidade);
});
const chaves = Float64Array.from(indices, chave);
const ref = comparar ? abrirHuffman(buffer) : null;
for (const auxiliar of comparar ? [false, true] : [false]) {
  const inicioIndice = Bun.nanoseconds();
  const bytesIndice = auxiliar ? leitor!.prepararIndice() : 0;
  const indiceMs = auxiliar ? (Bun.nanoseconds() - inicioIndice) / 1e6 : 0;
  if (ref) {
    for (let i = 0; i < 10000; i++) {
      const k =
        i < 64 ? chave(i) : i < 128 ? chave(n - 1 - (i - 64)) : chaves[i]!;
      if (JSON.stringify(ref.consultar(k)) !== JSON.stringify(consultar(k)))
        throw Error("Divergência " + k);
    }
  }
  for (let i = 0; i < 10000; i++) executar(chaves[i]!);
  const rodadas = Number(Bun.argv[5] ?? 1);
  if (!Number.isSafeInteger(rodadas) || rodadas < 1)
    throw Error("Rodadas inválidas");
  for (let rodada = 1; rodada <= rodadas; rodada++) {
    let feitas = 0;
    const inicio = Bun.nanoseconds();
    let tempo = 0;
    let primeiros500Micros: number | null = null;
    let primeiros2000Micros: number | null = null;
    while (feitas < total) {
      if (executar(chaves[feitas]!) !== indices[feitas])
        throw Error("Índice incorreto");
      feitas++;
      tempo = Bun.nanoseconds() - inicio;
      if (feitas === 500) primeiros500Micros = tempo / 500000;
      if (feitas === 2000) primeiros2000Micros = tempo / 2_000_000;
      if (tempo > limite) break;
    }
    console.log(
      JSON.stringify({
        rodada,
        largura,
        auxiliar,
        bytesIndice,
        indiceMs,
        aberturaMs,
        bytesTabelas: leitor?.bytesTabelas,
        primeiros500Micros,
        primeiros2000Micros,
        bloco:
          formato === "huffman"
            ? tamanho === "c032"
              ? 32
              : tamanho === "x008"
                ? 8
                : Number(tamanho)
            : null,
        variante: tamanho,
        formato,
        modo,
        feitas,
        total,
        tempoMs: tempo / 1e6,
        mediaMicros: tempo / feitas / 1000,
        porSegundo: Math.round((feitas * 1e9) / tempo),
        interrompido: feitas < total,
      }),
    );
  }
}
