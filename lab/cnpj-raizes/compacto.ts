import { abrir } from "./indice";
import { lerCampos } from "../../lib/cnpjs/binario";

const arquivo = "tmp/cnpjs-compacto.bin";
function mapear(path: string) {
  const b = Bun.mmap(path, { shared: false });
  return Buffer.from(b.buffer, b.byteOffset, b.byteLength);
}

function dicionario(bits: number, largura: 2 | 4) {
  const limite = 2 ** bits;
  const valores = Buffer.alloc(limite * largura);
  const mapa = new Map<number, number>();
  function adicionar(valor: number) {
    const anterior = mapa.get(valor);
    if (anterior !== undefined) return anterior;
    const i = mapa.size;
    if (i >= limite) throw Error("Dicionário excede " + bits + " bits");
    mapa.set(valor, i);
    valores.writeUIntBE(valor, i * largura, largura);
    return i;
  }
  return { adicionar, bytes: () => valores.subarray(0, mapa.size * largura) };
}

async function compactar() {
  const b = mapear("tmp/cnpjs-raizes.bin");
  const { inicio, quantidade: n } = abrir(b);
  const cep = dicionario(21, 4),
    grupo = dicionario(17, 4),
    abertura = dicionario(15, 2),
    situacao = dicionario(15, 2);
  const corpo = Buffer.alloc(n * 12 + Math.ceil((n * 6) / 8));
  for (let i = 0; i < n; i++) {
    const p = inicio + i * 15,
      q = i * 12;
    const endereco = b.readUInt32BE(p + 3);
    const cnae = (endereco >>> 27) * 64 + (b[p + 7]! >>> 2);
    const g = grupo.adicionar(cnae * 65536 + b[p + 12]! * 256 + b[p + 2]!);
    const c = cep.adicionar(endereco & 0x7ffffff);
    const a = abertura.adicionar(b.readUInt16BE(p)),
      s = situacao.adicionar(b.readUInt16BE(p + 13));
    corpo.writeUInt32BE(c * 2048 + (g & 2047), q);
    corpo.writeUInt32BE(a * 131072 + s * 4 + (b[p + 7]! & 3), q + 4);
    corpo.writeUInt32BE(b.readUInt32BE(p + 8), q + 8);
    // Os seis bits superiores do grupo são armazenados em sequência.
    const pos = n * 12 + Math.floor((i * 6) / 8),
      shift = (i * 6) % 8;
    const alto = g >>> 11;
    corpo[pos] = corpo[pos]! | ((alto << shift) & 255);
    if (shift > 2) corpo[pos + 1] = alto >>> (8 - shift);
  }
  const tabelas = [
    cep.bytes(),
    grupo.bytes(),
    abertura.bytes(),
    situacao.bytes(),
  ];
  const header = Buffer.alloc(20);
  header.write("C102");
  tabelas.forEach((t, i) => header.writeUInt32BE(t.length, 4 + i * 4));
  const w = Bun.file(arquivo).writer();
  for (const parte of [b.subarray(0, inicio), header, ...tabelas, corpo]) {
    w.write(parte);
    await w.flush();
  }
  await w.end();
  console.log({
    n,
    inicio,
    tabelas: tabelas.map((t) => t.length),
    corpo: corpo.length,
    total: Bun.file(arquivo).size,
  });
}

if (import.meta.main && Bun.argv[2] === "gerar") await compactar();

export function abrirCompacto(b = mapear(arquivo)) {
  const { inicio, quantidade: n, buscar } = abrir(b, true);
  if (b.toString("ascii", inicio, inicio + 4) !== "C102")
    throw Error("Formato inválido");
  const cep = inicio + 20,
    grupo = cep + b.readUInt32BE(inicio + 4),
    abertura = grupo + b.readUInt32BE(inicio + 8),
    situacao = abertura + b.readUInt32BE(inicio + 12),
    corpo = situacao + b.readUInt32BE(inicio + 16);
  const fim = corpo + 12 * n;
  if (fim + Math.ceil((n * 6) / 8) !== b.length)
    throw Error("Tamanho inconsistente");
  function reconstruir(i: number, out: Buffer) {
    if (!Number.isInteger(i) || i < 0 || i >= n)
      throw RangeError("Posição inválida");
    const q = corpo + i * 12,
      x = b.readUInt32BE(q),
      y = b.readUInt32BE(q + 4);
    const pos = fim + Math.floor((i * 6) / 8),
      shift = (i * 6) % 8;
    const alto = ((b[pos]! | ((b[pos + 1] ?? 0) << 8)) >>> shift) & 63;
    const g = b.readUInt32BE(grupo + 4 * (alto * 2048 + (x & 2047)));
    const cnae = g >>> 16;
    out.writeUInt16BE(b.readUInt16BE(abertura + 2 * (y >>> 17)), 5);
    out[7] = g & 255;
    out.writeUInt32BE(
      (cnae >>> 6) * 2 ** 27 + b.readUInt32BE(cep + 4 * (x >>> 11)),
      8,
    );
    out[12] = (cnae & 63) * 4 + (y & 3);
    out.writeUInt32BE(b.readUInt32BE(q + 8), 13);
    out[17] = (g >>> 8) & 255;
    out.writeUInt16BE(b.readUInt16BE(situacao + 2 * ((y >>> 2) & 32767)), 18);
  }
  function consultar(k: number) {
    const i = buscar(k);
    if (i < 0) return null;
    const out = Buffer.alloc(20);
    reconstruir(i, out);
    return { indice: i, ...lerCampos(out, 0) };
  }
  return { buscar, consultar, reconstruir, n };
}
if (import.meta.main && Bun.argv[2] === "validar") {
  const b = mapear("data/cnpjs.bin");
  const { buscar, reconstruir, n } = abrirCompacto();
  if (n * 20 !== b.length) throw Error("Quantidade incorreta");
  const out = Buffer.alloc(20);
  for (let i = 0; i < n; i++) {
    const p = i * 20;
    if (buscar(b.readUIntBE(p, 5)) !== i) throw Error("Busca incorreta: " + i);
    reconstruir(i, out);
    for (let j = 5; j < 20; j++)
      if (b[p + j] !== out[j]) throw Error("Divergência: " + [i, j]);
  }
  console.log("Registros validados:", n);
}
if (import.meta.main && Bun.argv[2] === "buscar") {
  const k = Bun.argv[3] ?? "";
  if (!/^\d{12}$/.test(k)) throw Error("Informe raiz e ordem com 12 dígitos");
  console.log(abrirCompacto().consultar(Number(k)));
}
