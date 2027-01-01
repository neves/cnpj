#!/usr/bin/env bun
//MISE description="Mede buscas binárias com cache aquecido no arquivo de 20 bytes"
import { REGISTRO, MAGIC, offsetRegistros, prefixoChave } from "../../lib/cnpjs/binario";
import { buscarComIndice } from "./buscar-bin";

// Referência de 5 bytes: 100 mil buscas em 90.663.413 ns.
const limite = 90_663_413;
const total = 100_000;
const dados = Bun.mmap(import.meta.dir + "/../../data/cnpjs.bin", {
  shared: false,
});
const view = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
const magic = view.getUint32(0);
if (magic !== MAGIC) throw new Error("Formato inválido: magic incorreto");
const maxPrefix = view.getUint32(4);
const dataOffset = offsetRegistros(maxPrefix);
const quantidade = (dados.length - dataOffset) / REGISTRO;
if (!Number.isInteger(quantidade) || !quantidade) throw Error("Arquivo inválido");
function chave(i: number) {
  const p = dataOffset + i * REGISTRO;
  let v = 0;
  for (let j = p; j < p + 5; j++) v = v * 256 + dados[j]!;
  return v;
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
for (let i = 0; i < 10000; i++) buscarComIndice(dados, view, chaves[i]!, maxPrefix);
let feitas = 0;
const inicio = Bun.nanoseconds();
let tempo = 0;
while (feitas < total) {
  if (buscarComIndice(dados, view, chaves[feitas]!, maxPrefix) !== indices[feitas])
    throw Error("Índice incorreto: " + feitas);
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
