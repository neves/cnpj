#!/usr/bin/env bun
//MISE description="Busca um CNPJ completo em data/cnpjs.bin"
//USAGE arg "<cnpj>" help="CNPJ com ou sem pontuação"
import { REGISTRO, MAGIC, offsetRegistros, prefixoChave, lerCampos } from "../../lib/cnpjs/binario";

export function buscar(dados: Uint8Array, chave: number, baseOffset = 0, nRegistros = dados.length / REGISTRO) {
  let inicio = 0;
  let fim = nRegistros - 1;
  while (inicio <= fim) {
    const meio = Math.floor((inicio + fim) / 2);
    const pos = baseOffset + meio * REGISTRO;
    let valor = 0;
    for (let i = pos; i < pos + 5; i++) valor = valor * 256 + dados[i]!;
    if (valor === chave) return meio;
    if (valor < chave) inicio = meio + 1;
    else fim = meio - 1;
  }
  return -1;
}

// Busca com índice de prefixo para cache frio rápido.
export function buscarComIndice(
  dados: Uint8Array,
  view: DataView,
  chave: number,
  maxPrefix: number,
): number {
  const p = prefixoChave(chave);
  if (p > maxPrefix) return -1;
  // índice começa no byte 8; cada entrada é uint32 big-endian.
  const idxBase = 8;
  const inicio = view.getUint32(idxBase + p * 4);
  const fim = view.getUint32(idxBase + (p + 1) * 4) - 1;
  if (inicio > fim) return -1;
  const dataOffset = offsetRegistros(maxPrefix);
  const indice = buscar(dados, chave, dataOffset + inicio * REGISTRO, fim - inicio + 1);
  return indice < 0 ? -1 : inicio + indice;
}

export function validar(entrada: string) {
  if (!/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(entrada))
    return null;
  const numero = entrada.replace(/\D/g, "");
  for (const n of [12, 13]) {
    let soma = 0;
    for (let i = 0; i < n; i++)
      soma += Number(numero[i]) * (2 + ((n - 1 - i) % 8));
    const resto = soma % 11;
    if (Number(numero[n]) !== (resto < 2 ? 0 : 11 - resto)) return null;
  }
  return Number(numero.slice(0, 12));
}

if (import.meta.main) {
  const chave = validar(Bun.argv[2] ?? "");
  if (chave === null) {
    console.error("CNPJ inválido");
    process.exit(2);
  }
  const dados = Bun.mmap(import.meta.dir + "/../../data/cnpjs.bin", {
    shared: false,
  });
  const view = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
  const magic = view.getUint32(0);
  if (magic !== MAGIC) throw new Error("Formato inválido: magic incorreto");
  const maxPrefix = view.getUint32(4);
  const nRegistros = (dados.length - offsetRegistros(maxPrefix)) / REGISTRO;
  if (!Number.isInteger(nRegistros)) throw new Error("Arquivo truncado");
  const inicio = Bun.nanoseconds();
  const indice = buscarComIndice(dados, view, chave, maxPrefix);
  const micros = (Bun.nanoseconds() - inicio) / 1000;
  // lerCampos usa offsets relativos à área de registros; passar offset absoluto.
  const dataOffset = offsetRegistros(maxPrefix);
  console.log({
    encontrado: indice >= 0,
    indice,
    ...(indice >= 0 ? lerCampos(dados, indice, dataOffset) : {}),
    micros,
  });
  if (indice < 0) process.exitCode = 1;
}
