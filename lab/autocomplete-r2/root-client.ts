import { validar } from "../../../cnpj-client/src/chave.ts";
import { cadastro, date } from "../../../cnpj-client/src/campos.ts";

const pageSize = 8192, pagesPerObject = 65536;
const rootSpan = 118, rootPages = Math.ceil(100_000_000 / rootSpan);
const branchPages = 16 * pagesPerObject - rootPages;
// Stable C5/C6 dictionary IDs.
// The array order is part of the C5/C6 wire format.
const domainTable = "gmail.com|hotmail.com|yahoo.com.br|outlook.com|terra.com.br|uol.com.br|icloud.com|bol.com.br|contabilizei.com.br|maismei.com.br".split("|");
const statusTable = "011601700111013401120374032103180382031703720380036103150340033803410339033603440350035103490362034203460348035203530347034504630432041504640436048104130414080108710867087308540875080208370809080508150806086608040810080708310803083308080828083408390838081608930811";
const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid CNPJ page");
}

function findPage(buffer: ArrayBuffer, id: string, root: number, order: number) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  check(bytes.length >= 2);
  const count = view.getUint16(0, true);
  const main = order === 1;
  const bitmapBytes = Math.ceil(rootSpan / 8);
  const columns = 2 + (main ? bitmapBytes : 4 * count);
  check(columns + 14 * count <= bytes.length);
  let index = -1;
  if (main) {
    const offset = root % rootSpan;
    const present = (i: number) => (bytes[2 + (i >> 3)] >> (i & 7)) & 1;
    if (!present(offset)) return null;
    index = 0;
    for (let i = 0; i < offset; i++) index += present(i);
    check(index < count);
  } else {
    const key = Math.floor(root / branchPages) * 2 ** 21 + order;
    for (let i = 0; i < count; i++) {
      const candidate = bytes[2 + i] + bytes[2 + count + i] * 256 +
        bytes[2 + 2 * count + i] * 65536 + bytes[2 + 3 * count + i] * 16777216;
      if (candidate === key) { index = i; break; }
    }
    if (index < 0) return null;
  }
  const col = (field: number, i = index) => bytes[columns + (field - 6) * count + i];
  const inactive = col(6);
  let dateDays = 0, inactiveCount = 0, inactiveIndex = 0;
  for (let i = 0; i < count; i++) {
    const flag = col(6, i);
    check(flag <= 1);
    inactiveCount += flag;
    if (i < index) inactiveIndex += flag;
    if (i <= index) dateDays = (dateDays + col(7, i) + 256 * col(8, i)) & 65535;
  }
  const status = columns + 14 * count;
  let offset = status + 3 * inactiveCount;
  check(offset <= bytes.length);
  const lengths = (i: number) => {
    const flags = col(19, i);
    return [col(14, i), col(15, i), flags & 32 ? 8 : 0, col(16, i), col(17, i),
      col(18, i) & 63, flags & 64 ? 10 : 0, flags & 128 ? 10 : 0];
  };
  for (let i = 0; i < index; i++) for (const length of lengths(i)) offset += length;
  const fields = lengths(index).map(length => {
    check(offset + length <= bytes.length);
    const value = length ? text.decode(bytes.subarray(offset, offset + length)) : null;
    offset += length;
    return value;
  });
  let [name, nome_fantasia, cep, numero, complemento, email, telefone_1, telefone_2] = fields;
  if (email && !(col(18) & 64)) {
    const domain = domainTable[col(19) & 31];
    check(domain);
    email += "@" + domain;
  }
  const flags = col(9);
  if (flags & 128)
    name = id.slice(0, 2) + "." + id.slice(2, 5) + "." + id.slice(5, 8) + " " + (name ?? "");
  const cnae = col(11) + 256 * col(12) + 65536 * col(13);
  let registration;
  if (inactive) {
    const start = bytes[status + inactiveIndex] * 4;
    const pair = statusTable.slice(start, start + 4);
    check(pair.length === 4);
    registration = {
      situacao_cadastral: pair.slice(0, 2),
      motivo_situacao_cadastral: pair.slice(2),
      data_situacao_cadastral: date(bytes[status + inactiveCount + inactiveIndex] +
        256 * bytes[status + 2 * inactiveCount + inactiveIndex]),
    };
  }
  return {
    ...registration, ...cadastro(flags, col(10)),
    razao_social: name ?? "", data_abertura: date(dateDays),
    cnae_principal: String(cnae).padStart(7, "0"),
    nome_fantasia, cep, numero, complemento, email, telefone_1, telefone_2,
  };
}

export function criarAutocompleteR2(base = "https://r2-cache.cnpj.dpdns.org", obter = fetch) {
  const directory = new URL(base.replace(/\/$/, "") + "/");
  return async function buscarCnpjCompleto(input: string) {
    const key = validar(input);
    if (!key) return null;
    const { id, root, order } = key;
    const page = order === 1 ? Math.floor(root / rootSpan) :
      rootPages + (root + 7919 * (order - 2)) % branchPages;
    const object = String(Math.floor(page / pagesPerObject)).padStart(2, "0");
    const start = (page % pagesPerObject) * pageSize;
    const range = `${start}-${start + pageSize - 1}`;
    const response = await obter(new URL(object + ".bin", directory), {
      headers: { Range: "bytes=" + range }, redirect: "error",
    });
    if (response.status !== 206 ||
      response.headers.get("Content-Range") !== `bytes ${range}/${pageSize * pagesPerObject}`) {
      await response.body?.cancel();
      throw new Error("Invalid CNPJ Range response");
    }
    const frame = await response.arrayBuffer();
    check(frame.byteLength === pageSize);
    const length = new DataView(frame).getUint16(0, true);
    check(length > 0 && length <= pageSize - 2);
    const compressed = new Uint8Array(frame, 2, length);
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    return findPage(await new Response(stream).arrayBuffer(), id, root, order);
  };
}
