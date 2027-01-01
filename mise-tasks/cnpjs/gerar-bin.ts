#!/usr/bin/env bun
//MISE description="Gera data/cnpjs.bin em ordem crescente"
//USAGE arg "[sqlite]" help="Base de estabelecimentos"
import {
  REGISTRO,
  MAGIC,
  prefixoChave,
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

// O índice de prefixo mapeia os 3 bytes superiores de cada chave de 5 bytes
// ao índice do primeiro registro com aquele prefixo. Com ~5 registros por bucket
// (100 bytes), cada consulta em cache frio acessa 1 página de disco em vez de 26.
//
// Estratégia de dois passes:
//   Passo 1 — varredura leve: descobre max_prefix e count sem guardar os dados.
//   Passo 2 — gravação: escreve cabeçalho + espaço reservado para o índice +
//             registros; ao mesmo tempo preenche o array do índice em memória.
//   Passo 3 — patch: sobrescreve o espaço reservado com o índice final.

let count = 0,
  semTelefone = 0,
  semNatureza = 0,
  semCnae = 0,
  semData = 0;

const codificar = criarCodificador();

const SQL = `
  SELECT cnpj_basico * 10000 + cnpj_ordem AS chave,
         data_inicio_atividade AS data,
         situacao_cadastral AS situacao,
         identificador_matriz_filial AS tipo,
         cep,
         cnae_fiscal_principal AS cnae,
         ddd_1 AS ddd, telefone_1 AS fone,
         data_situacao_cadastral AS situacaoData
  FROM estabelecimentos
  WHERE typeof(cnpj_basico) = 'integer' AND cnpj_basico BETWEEN 0 AND 99999999
    AND typeof(cnpj_ordem) = 'integer' AND cnpj_ordem BETWEEN 0 AND 9999
  ORDER BY cnpj_basico, cnpj_ordem
`;
type Linha = {
  chave: number; data: number | null; situacao: string; tipo: number;
  cep: number | string | null; cnae: number; ddd: string | number;
  fone: string | number; situacaoData: number;
};

// --- Passo 1: descobrir max_prefix e count ---
let maxPrefix = 0;
{
  let prev = -1;
  for (const { chave } of db.query<{ chave: number }, []>(SQL).iterate()) {
    if (chave <= prev) throw new Error("Fora de ordem: " + chave);
    prev = chave;
    const p = prefixoChave(chave);
    if (p > maxPrefix) maxPrefix = p;
    count++;
  }
}

// --- Passo 2: gravar registros e construir índice em memória ---
const indice = new Uint32Array(maxPrefix + 2); // zerado por padrão
const dataOffset = 8 + (maxPrefix + 2) * 4;   // bytes até os registros

try {
  const fd = await Bun.file(partial).writer();
  const header = Buffer.alloc(8);
  header.writeUInt32BE(MAGIC, 0);
  header.writeUInt32BE(maxPrefix, 4);
  fd.write(header);
  // Reservar espaço para o índice (será sobrescrito no passo 3).
  fd.write(new Uint8Array((maxPrefix + 2) * 4));

  const buf = Buffer.alloc(REGISTRO * 65536);
  let off = 0;
  let ri = 0; // índice do registro atual
  let pAtual = -1;

  async function flush() {
    fd.write(buf.subarray(0, off));
    await fd.flush();
    off = 0;
  }

  for (const { chave, data, situacao, tipo, cep, cnae, ddd, fone, situacaoData }
       of db.query<Linha, []>(SQL).iterate()) {
    const p = prefixoChave(chave);
    for (let g = pAtual + 1; g <= p; g++) indice[g] = ri;
    pAtual = p;

    off = buf.writeUIntBE(chave, off, 5);
    off = buf.writeUInt16BE(codificar(data), off);
    const status = situacoes.indexOf(situacao);
    if (status < 0 || (tipo !== 1 && tipo !== 2))
      throw Error("Indicadores inválidos: " + [chave, situacao, tipo]);
    buf[off++] = porRaiz[Math.floor(chave / 10000)]! | status | ((tipo - 1) << 3);
    const tel = telefone(ddd, fone);
    const nat = natureza[Math.floor(chave / 10000)]!;
    const atividade = indiceCnae.get(cnae) ?? 0;
    const dataStatus = codificar(situacaoData || null, true);
    if (!tel) semTelefone++;
    if (!nat) semNatureza++;
    if (!atividade) semCnae++;
    if (dataStatus === 65535) semData++;
    off = escreverCampos(buf, off, cep, atividade, tel, nat, dataStatus);
    ri++;
    if (off === buf.length) await flush();
  }
  if (off) await flush();
  // Preencher sentinela e gaps finais.
  for (let g = pAtual + 1; g <= maxPrefix + 1; g++) indice[g] = count;
  await fd.end();

  // --- Passo 3: sobrescrever o espaço do índice com os valores reais em big-endian ---
  const { open } = await import("node:fs/promises");
  const fh = await open(partial, "r+");
  try {
    const idxBuf = Buffer.alloc((maxPrefix + 2) * 4);
    for (let i = 0; i <= maxPrefix + 1; i++) idxBuf.writeUInt32BE(indice[i]!, i * 4);
    await fh.write(idxBuf, 0, idxBuf.length, 8);
  } finally {
    await fh.close();
  }

  const esperado = dataOffset + count * REGISTRO;
  if (Bun.file(partial).size !== esperado)
    throw new Error("Saída inválida: tamanho incorreto");
  await rename(partial, target);
  console.log({
    registros: count,
    semTelefone,
    semNatureza,
    semCnae,
    semData,
    maxPrefix,
    indiceBytes: (maxPrefix + 2) * 4,
    bytes: esperado,
  });
} finally {
  db.close();
  await rm(partial, { force: true });
}
