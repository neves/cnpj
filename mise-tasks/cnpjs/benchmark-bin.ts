#!/usr/bin/env bun
//MISE description="Mede buscas binárias com cache aquecido no arquivo de 20 bytes"
import { REGISTRO } from "../../lib/cnpjs/binario";
import { buscar } from "./buscar-bin";

// Referência de 5 bytes: 100 mil buscas em 90.663.413 ns.
const limite = 90_663_413;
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
let seed = 202612;
const indices = Uint32Array.from({ length: total }, () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * quantidade);
});
const chaves = Float64Array.from(indices, chave);
for (let i = 0; i < 10000; i++) buscar(dados, chaves[i]!);
let feitas = 0;
const inicio = Bun.nanoseconds();
let tempo = 0;
while (feitas < total) {
  if (buscar(dados, chaves[feitas]!) !== indices[feitas])
    throw Error("Índice incorreto");
  feitas++;
  tempo = Bun.nanoseconds() - inicio;
  if (tempo > limite) break;
}
console.log({
  feitas,
  total,
  tempoMs: tempo / 1e6,
  mediaMicros: tempo / feitas / 1000,
  porSegundo: Math.round((feitas * 1e9) / tempo),
  interrompido: feitas < total,
});
