#!/usr/bin/env bun
//MISE description="Gera data/cnpjs.bin em ordem crescente"
//USAGE arg "[sqlite]" help="Base de estabelecimentos"
import {
  REGISTRO,
  criarCodificador,
  escreverCampos,
  indiceNatureza,
  indiceCnae,
  telefone,
  situacoes,
  portes,
} from "../../lib/cnpjs/binario";
import { Database } from "bun:sqlite";
import { rename, rm } from "node:fs/promises";

import { join, dirname } from "node:path";
const codificar = criarCodificador();
const root = import.meta.dir + "/../..";
const source =
  Bun.argv[2] ?? root + "/tmp/json-lab-202612/estabelecimentos.sqlite";
// As bases da mesma competência ficam lado a lado. Sem registro no
// Simples, nenhum dos dois indicadores de opção é marcado.
const natureza = new Uint8Array(100_000_000);
const porRaiz = new Uint8Array(100_000_000);
const filtro =
  "typeof(cnpj_basico) = 'integer' AND cnpj_basico BETWEEN 0 AND 99999999";
function carregar<T>(
  nome: "empresas" | "simples",
  campos: string,
  registrar: (row: T) => void,
) {
  const base = new Database(join(dirname(source), nome + ".sqlite"), {
    readonly: true,
  });
  try {
    for (const row of base
      .query<T, []>(
        `SELECT cnpj_basico, ${campos} FROM ${nome} WHERE ${filtro}`,
      )
      .iterate())
      registrar(row);
  } finally {
    base.close();
  }
}
carregar<{
  cnpj_basico: number;
  natureza_juridica: number;
  porte_empresa: string | null;
}>(
  "empresas",
  "porte_empresa,natureza_juridica",
  ({ cnpj_basico, porte_empresa, natureza_juridica }) => {
    natureza[cnpj_basico] = indiceNatureza.get(natureza_juridica) ?? 0;
    const porte = portes.indexOf(porte_empresa || "00");
    if (porte < 0) throw Error("Porte inválido: " + porte_empresa);
    porRaiz[cnpj_basico] = porte << 4;
  },
);
carregar<{ cnpj_basico: number; opcao_simples: number; opcao_mei: number }>(
  "simples",
  "opcao_simples, opcao_mei",
  ({ cnpj_basico, opcao_simples, opcao_mei }) => {
    porRaiz[cnpj_basico] =
      porRaiz[cnpj_basico]! |
      (opcao_simples === 1 ? 64 : 0) |
      (opcao_mei === 1 ? 128 : 0);
  },
);
const db = new Database(source, { readonly: true });
const target = root + "/data/cnpjs.bin";
const partial = target + "." + process.pid + ".tmp";
const writer = Bun.file(partial).writer();
const buffer = Buffer.alloc(REGISTRO * 65536);
let offset = 0;
let previous = -1;
let count = 0,
  semTelefone = 0,
  semNatureza = 0,
  semCnae = 0,
  semData = 0;

try {
  const rows = db.query<
    {
      cnae: number;
      ddd: string | number;
      fone: string | number;
      situacaoData: number;
      chave: number;
      data: number | null;
      situacao: string;
      tipo: number;
      cep: number | string | null;
    },
    []
  >(`
    SELECT cnpj_basico * 10000 + cnpj_ordem AS chave, data_inicio_atividade AS data, situacao_cadastral AS situacao, identificador_matriz_filial AS tipo, cep, cnae_fiscal_principal AS cnae, ddd_1 AS ddd, telefone_1 AS fone, data_situacao_cadastral AS situacaoData
    FROM estabelecimentos
    WHERE typeof(cnpj_basico) = 'integer' AND cnpj_basico BETWEEN 0 AND 99999999
      AND typeof(cnpj_ordem) = 'integer' AND cnpj_ordem BETWEEN 0 AND 9999
    ORDER BY cnpj_basico, cnpj_ordem
  `);
  for (const {
    chave,
    data,
    situacao,
    tipo,
    cep,
    cnae,
    ddd,
    fone,
    situacaoData,
  } of rows.iterate()) {
    if (chave <= previous)
      throw new Error("Chave repetida ou fora de ordem: " + chave);
    previous = chave;
    offset = buffer.writeUIntBE(chave, offset, 5);
    offset = buffer.writeUInt16BE(codificar(data), offset);
    const status = situacoes.indexOf(situacao);
    if (status < 0 || (tipo !== 1 && tipo !== 2))
      throw Error("Indicadores inválidos: " + [chave, situacao, tipo]);
    buffer[offset++] =
      porRaiz[Math.floor(chave / 10000)]! | status | ((tipo - 1) << 3);
    const tel = telefone(ddd, fone);
    const nat = natureza[Math.floor(chave / 10000)]!;
    const atividade = indiceCnae.get(cnae) ?? 0;
    const dataStatus = codificar(situacaoData || null, true);
    if (!tel) semTelefone++;
    if (!nat) semNatureza++;
    if (!atividade) semCnae++;
    if (dataStatus === 65535) semData++;
    offset = escreverCampos(
      buffer,
      offset,
      cep,
      atividade,
      tel,
      nat,
      dataStatus,
    );
    count++;
    if (offset === buffer.length) {
      writer.write(buffer);
      await writer.flush();
      offset = 0;
    }
  }
  if (offset) writer.write(buffer.subarray(0, offset));
  await writer.end();
  if (!count || Bun.file(partial).size !== count * REGISTRO)
    throw new Error("Saída inválida");
  await rename(partial, target);
  console.log({
    registros: count,
    semTelefone,
    semNatureza,
    semCnae,
    semData,
    bytes: count * REGISTRO,
  });
} finally {
  db.close();
  await rm(partial, { force: true });
}
