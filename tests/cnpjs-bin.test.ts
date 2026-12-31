import { expect, test } from "bun:test";
import {
  indicadores,
  escreverCampos,
  lerCampos,
  indiceCnae,
  indiceNatureza,
  telefone,
  abertura,
  criarCodificador,
  codificarCep,
  lerCep,
  REGISTRO,
} from "../lib/cnpjs/binario";
import { buscar } from "../mise-tasks/cnpjs/buscar-bin";

test("busca com registros de vinte bytes e datas em UTC", () => {
  const codificar = criarCodificador();
  const dados = Buffer.alloc(REGISTRO * 4);
  const datas = [18900101, 20000229, 20690605, null];
  const chaves = [1, 3, 4294967296, 999999999999];
  chaves.forEach((chave, i) => {
    dados.writeUIntBE(chave, i * REGISTRO, 5);
    dados.writeUInt16BE(codificar(datas[i]!), i * REGISTRO + 5);
  });
  chaves.forEach((chave, i) => expect(buscar(dados, chave)).toBe(i));
  expect(buscar(dados, 2)).toBe(-1);
  expect(chaves.map((_, i) => abertura(dados, i))).toEqual([
    "1890-01-01",
    "2000-02-29",
    "2069-06-05",
    null,
  ]);
  expect(() => codificar(19000229)).toThrow();
  expect(() => codificar(20690606)).toThrow();
});

test("indicadores de cadastro e opções tributárias independentes", () => {
  expect(indicadores(0)).toEqual({
    situacaoCadastral: "01",
    matrizFilial: "matriz",
    porteEmpresa: "00",
    optanteSimples: false,
    optanteMei: false,
  });
  expect(indicadores(0x7c)).toEqual({
    situacaoCadastral: "08",
    matrizFilial: "filial",
    porteEmpresa: "05",
    optanteSimples: true,
    optanteMei: false,
  });
  expect(indicadores(0xd1)).toEqual({
    situacaoCadastral: "02",
    matrizFilial: "matriz",
    porteEmpresa: "01",
    optanteSimples: true,
    optanteMei: true,
  });
});

test("CEP em 27 bits preserva zeros e ignora os cinco bits reservados", () => {
  const dados = Buffer.alloc(REGISTRO * 2);
  for (const [cep, esperado] of [
    [0, "00000000"],
    ["01234567", "01234567"],
    [99999999, "99999999"],
    [null, null],
    ["inválido", null],
  ] as const) {
    dados.writeUInt32BE(codificarCep(cep) + 0xf8000000, REGISTRO + 8);
    expect(lerCep(dados, 1)).toBe(esperado);
  }
});

test("campos compartilhados em 20 bytes", () => {
  const b = Buffer.alloc(40);
  const data = criarCodificador()(20051103);
  expect(REGISTRO).toBe(20);
  for (const [ddd, tel, esperado] of [
    [" 011", "1234-5678", "1112345678"],
    [99, 999999999, "99999999999"],
    [61, 900000001, "61900000001"],
    [0, 12345678, null],
    [11, 800000000, null],
  ] as const) {
    expect(
      escreverCampos(
        b,
        28,
        99999999,
        indiceCnae.get(6422100)!,
        telefone(ddd, tel),
        indiceNatureza.get(2038)!,
        data,
      ),
    ).toBe(40);
    expect(lerCampos(b, 1)).toMatchObject({
      cep: "99999999",
      cnaePrincipal: "6422100",
      telefone: esperado,
      naturezaJuridica: "2038",
      dataSituacaoCadastral: "2005-11-03",
    });
  }
  escreverCampos(b, 8, null, 0, 0, 0, 65535);
  expect(lerCampos(b, 0)).toMatchObject({
    cep: null,
    cnaePrincipal: null,
    telefone: null,
    naturezaJuridica: null,
    dataSituacaoCadastral: null,
  });
});
