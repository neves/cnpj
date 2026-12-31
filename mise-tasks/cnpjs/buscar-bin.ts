#!/usr/bin/env bun
//MISE description="Busca um CNPJ completo em data/cnpjs.bin"
//USAGE arg "<cnpj>" help="CNPJ com ou sem pontuação"
import { REGISTRO, lerCampos } from "../../lib/cnpjs/binario";

export function buscar(dados: Uint8Array, chave: number) {
  let inicio = 0;
  let fim = dados.length / REGISTRO - 1;
  while (inicio <= fim) {
    const meio = Math.floor((inicio + fim) / 2);
    const pos = meio * REGISTRO;
    let valor = 0;
    for (let i = pos; i < pos + 5; i++) valor = valor * 256 + dados[i]!;
    if (valor === chave) return meio;
    if (valor < chave) inicio = meio + 1;
    else fim = meio - 1;
  }
  return -1;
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
  if (dados.length % REGISTRO) throw new Error("Arquivo truncado");
  const inicio = Bun.nanoseconds();
  const indice = buscar(dados, chave);
  const micros = (Bun.nanoseconds() - inicio) / 1000;
  console.log({
    encontrado: indice >= 0,
    indice,
    ...(indice >= 0 ? lerCampos(dados, indice) : {}),
    micros,
  });
  if (indice < 0) process.exitCode = 1;
}
