// Big-endian: raiz e ordem (5 bytes), dias desde a época (2 bytes), indicadores (1 byte).
export const REGISTRO = 20;
const EPOCA = Date.UTC(1890, 0, 1);
const DIA = 86400000;
const AUSENTE = 65535;

// Formato do arquivo com índice de prefixo:
//   magic (4 bytes)  — "CNPJ"
//   max_prefix (4 bytes uint32 big-endian) — prefixo mais alto presente
//   índice (max_prefix+2 entradas, uint32 big-endian) — índice[p] = primeiro registro com prefixo >= p
//   registros (N × REGISTRO bytes)
export const MAGIC = 0x434e504a; // "CNPJ"
// Offset em bytes onde começam os registros dado max_prefix.
export function offsetRegistros(maxPrefix: number) {
  return 8 + (maxPrefix + 2) * 4;
}
// Extrai os 3 bytes superiores de uma chave de 5 bytes (bits 39..16).
export function prefixoChave(chave: number) {
  return Math.floor(chave / 65536);
}

export function criarCodificador() {
  const dias = new Map<number, number>();
  for (let i = 0; i < AUSENTE; i++) {
    const d = new Date(EPOCA + i * DIA);
    dias.set(
      d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(),
      i,
    );
  }
  return (data: number | null, tolerarInvalida = false) => {
    if (data === null || data === 0) return AUSENTE;
    const valor = dias.get(data);
    if (valor === undefined && tolerarInvalida) return AUSENTE;
    if (valor === undefined)
      throw new Error("Data inválida ou fora do intervalo: " + data);
    return valor;
  };
}

export function abertura(dados: Uint8Array, indice: number, base = 0) {
  return lerData(dados, base + indice * REGISTRO + 5);
}
function lerData(dados: Uint8Array, pos: number) {
  const dias = dados[pos]! * 256 + dados[pos + 1]!;
  return dias === AUSENTE
    ? null
    : new Date(EPOCA + dias * DIA).toISOString().slice(0, 10);
}

// Bits 0–2: situação, 3: filial, 4–5: porte, 6: Simples, 7: MEI.
export const situacoes = ["01", "02", "03", "04", "08", "00"];
export const portes = ["00", "01", "03", "05"];

export function indicadores(byte: number) {
  return {
    situacaoCadastral: situacoes[byte & 7],
    matrizFilial: byte & 8 ? "filial" : "matriz",
    porteEmpresa: portes[(byte >> 4) & 3],
    optanteSimples: Boolean(byte & 64),
    optanteMei: Boolean(byte & 128),
  };
}

// Bytes 8–11: cinco bits superiores do CNAE e 27 bits de CEP.
const MASCARA_CEP = 0x07ffffff;
export function codificarCep(cep: number | string | null) {
  if (cep === null || cep === "") return MASCARA_CEP;
  if (typeof cep === "string" && !/^\d{1,8}$/.test(cep)) return MASCARA_CEP;
  const n = Number(cep);
  return Number.isInteger(n) && n >= 0 && n <= 99999999 ? n : MASCARA_CEP;
}

export function lerCep(dados: Uint8Array, indice: number, base = 0) {
  const pos = base + indice * REGISTRO + 8;
  const cep =
    ((dados[pos]! & 7) << 24) |
    (dados[pos + 1]! << 16) |
    (dados[pos + 2]! << 8) |
    dados[pos + 3]!;
  return cep === MASCARA_CEP ? null : String(cep).padStart(8, "0");
}

// Índices estáveis. Acrescentar novos códigos sempre no fim das listas.
import { cnaes, naturezas, ddds } from "./dicionarios.json";
function indices(codigos: number[], bits: number) {
  if (codigos.length >= 2 ** bits) throw Error("Dicionário excede o campo");
  return new Map(codigos.map((codigo, i) => [codigo, i + 1]));
}
export const indiceCnae = indices(cnaes, 11);
export const indiceNatureza = indices(naturezas, 8);
const indiceDdd = indices(ddds, 7);
type Campo = number | string | null;
function digitos(valor: Campo) {
  return typeof valor === "number"
    ? valor
    : Number(valor?.replace(/[^0-9]/g, ""));
}
// Zero indica ausência. Cada DDD tem 100 milhões de sufixos de 8
// dígitos, com ou sem o prefixo 9. O bit baixo indica o prefixo.
export function telefone(ddd: Campo, numero: Campo) {
  const grupo = indiceDdd.get(digitos(ddd));
  if (!grupo) return 0;
  const n = digitos(numero);
  const nove = n >= 900000000 && n <= 999999999;
  if (!nove && !(n >= 10000000 && n <= 99999999)) return 0;
  return ((grupo - 1) * 100000000 + (n % 100000000)) * 2 + Number(nove) + 1;
}
// Bytes 8–11: CNAE alto + CEP. Bytes 12–16: CNAE baixo + telefone.
// Byte 17: natureza. Bytes 18–19: data da situação.
export function escreverCampos(
  b: Buffer,
  pos: number,
  cep: Campo,
  cnae: number,
  fone: number,
  natureza: number,
  data: number,
) {
  b.writeUInt32BE((cnae >> 6) * 2 ** 27 + codificarCep(cep), pos);
  b.writeUIntBE((cnae & 63) * 2 ** 34 + fone, pos + 4, 5);
  b[pos + 9] = natureza;
  return b.writeUInt16BE(data, pos + 10);
}

export function lerCampos(dados: Uint8Array, indice: number, base = 0) {
  const p = base + indice * REGISTRO;
  const atividade = (dados[p + 8]! >> 3) * 64 + (dados[p + 12]! >> 2);
  let valor = dados[p + 12]! & 3;
  for (let i = p + 13; i <= p + 16; i++) valor = valor * 256 + dados[i]!;
  const n = Math.floor((valor - 1) / 2);
  const fone =
    valor === 0
      ? null
      : String(ddds[Math.floor(n / 100000000)]) +
        (valor % 2 === 0 ? "9" : "") +
        String(n % 100000000).padStart(8, "0");
  return {
    dataAbertura: abertura(dados, indice, base),
    ...indicadores(dados[p + 7]!),
    cep: lerCep(dados, indice, base),
    cnaePrincipal: atividade
      ? String(cnaes[atividade - 1]).padStart(7, "0")
      : null,
    telefone: fone,
    naturezaJuridica: dados[p + 17]
      ? String(naturezas[dados[p + 17]! - 1]).padStart(4, "0")
      : null,
    dataSituacaoCadastral: lerData(dados, p + 18),
  };
}
