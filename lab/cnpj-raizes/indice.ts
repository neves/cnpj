// Cada bloco cobre 1024 raízes. Dois contadores acumulados de 32 bits
// (ordens 0001 e demais), seguidos de 1024 bits de presença de 0001.
const B = 1024,
  TAM = 136,
  N = Math.ceil(100_000_000 / B),
  BASE = (N + 1) * TAM;
function pop(x: number) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
export function abrir(bytes: Uint8Array, compacto = false, esparso = false) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const TAM = esparso ? 12 : 136,
    dir = (N + 1) * TAM,
    BASE = dir + (esparso ? v.getUint32(N * TAM + 8) & 0xffffff : 0);
  const outras = v.getUint32(N * TAM + 4);
  const inicio = BASE + 3 * outras;
  const quantidade = outras + v.getUint32(N * TAM);
  if (
    inicio > bytes.length ||
    (!compacto && inicio + 15 * quantidade !== bytes.length)
  )
    throw Error("Arquivo inconsistente");
  function extra(i: number) {
    const p = BASE + 3 * i;
    return v.getUint16(p) * 256 + v.getUint8(p + 2);
  }
  function buscar(k: number) {
    if (!Number.isSafeInteger(k) || k < 0 || k >= 1e12) return -1;
    const raiz = Math.floor(k / 10000),
      ordem = k % 10000;
    const p = Math.floor(raiz / B) * TAM,
      local = raiz % B;
    const alvo = local * 10000 + ordem;
    let lo = v.getUint32(p + 4),
      hi = v.getUint32(p + TAM + 4);
    const fim = hi;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (extra(m) < alvo) lo = m + 1;
      else hi = m;
    }
    const desc = esparso ? v.getUint32(p + 8) : 0,
      tipo = desc >>> 24,
      mapa = esparso ? dir + (desc & 0xffffff) : p + 8;
    if (tipo) {
      const presentes = v.getUint32(p + TAM) - v.getUint32(p);
      const n = tipo === 1 ? presentes : B - presentes;
      function item(i: number) {
        const bit = i * 10;
        return (v.getUint16(mapa + (bit >>> 3)) >>> (6 - (bit % 8))) & 1023;
      }
      let a = 0,
        b = n;
      while (a < b) {
        const m = (a + b) >>> 1;
        if (item(m) < local) a = m + 1;
        else b = m;
      }
      const tem = (a < n && item(a) === local) === (tipo === 1);
      if (ordem === 1 ? !tem : lo === fim || extra(lo) !== alvo) return -1;
      return (
        v.getUint32(p) +
        lo +
        (tipo === 1 ? a : local - a) +
        Number(ordem > 1 && tem)
      );
    }
    const palavra = mapa + 4 * (local >>> 5),
      mask = 1 << (local & 31);
    const bits = v.getUint32(palavra);
    if (ordem === 1 ? !(bits & mask) : lo === fim || extra(lo) !== alvo)
      return -1;
    let pos = v.getUint32(p) + lo + pop(bits & (mask - 1));
    for (let i = mapa; i < palavra; i += 4) pos += pop(v.getUint32(i));
    if (ordem > 1 && bits & mask) pos++;
    return pos;
  }
  return { buscar, inicio, quantidade };
}
export function gerar(origem: Buffer) {
  const n = origem.length / 20;
  if (!Number.isInteger(n)) throw Error("Entrada truncada");
  const tabela = Buffer.alloc(BASE);
  let anterior = -1,
    raizes = 0,
    multiplas = 0,
    maximo = 0,
    grupo = 0,
    um = 0,
    bloco = 0;
  for (let i = 0; i < n; i++) {
    const k = origem.readUIntBE(i * 20, 5);
    if (k <= anterior || k >= 1e12) throw Error("Chave inválida");
    const r = Math.floor(k / 10000);
    if (r !== Math.floor(anterior / 10000)) {
      raizes++;
      grupo = 0;
    }
    if (++grupo === 2) multiplas++;
    maximo = Math.max(maximo, grupo);
    anterior = k;
    while (bloco <= Math.floor(r / B)) {
      tabela.writeUInt32BE(um, bloco * TAM);
      tabela.writeUInt32BE(i - um, bloco * TAM + 4);
      bloco++;
    }
    if (k % 10000 === 1) {
      const p = (bloco - 1) * TAM + 8 + 4 * ((r % B) >>> 5);
      tabela.writeUInt32BE((tabela.readUInt32BE(p) | (1 << (r & 31))) >>> 0, p);
      um++;
    }
  }
  for (; bloco <= N; bloco++) {
    tabela.writeUInt32BE(um, bloco * TAM);
    tabela.writeUInt32BE(n - um, bloco * TAM + 4);
  }
  const inicio = BASE + (n - um) * 3;
  console.log({
    n,
    raizes,
    multiplas,
    maximo,
    um,
    outras: n - um,
    semUm: raizes - um,
    tabela: BASE,
    inicio,
    total: inicio + n * 15,
  });
  const saida = Buffer.allocUnsafe(inicio + n * 15);
  tabela.copy(saida);
  let p = BASE;
  for (let i = 0; i < n; i++) {
    const k = origem.readUIntBE(i * 20, 5);
    if (k % 10000 !== 1) p = saida.writeUIntBE(k % (B * 10000), p, 3);
    for (let j = 0; j < 15; j++)
      saida[inicio + i * 15 + j] = origem[i * 20 + 5 + j]!;
  }
  return saida;
}
if (import.meta.main) {
  const src = Bun.mmap("data/cnpjs.bin", { shared: false });
  const b = Buffer.from(src.buffer, src.byteOffset, src.length);
  const out = gerar(b);
  await Bun.write("tmp/cnpjs-raizes.bin", out);
  const { buscar, inicio } = abrir(
    Bun.mmap("tmp/cnpjs-raizes.bin", { shared: false }),
  );
  for (let i = 0; i < b.length / 20; i++) {
    const k = b.readUIntBE(i * 20, 5);
    if (buscar(k) !== i) throw Error("Índice incorreto: " + i);
    for (let j = 0; j < 15; j++)
      if (b[i * 20 + 5 + j] !== out[inicio + i * 15 + j])
        throw Error("Dados divergentes: " + i);
    if (i && k > b.readUIntBE(i * 20 - 20, 5) + 1 && buscar(k - 1) !== -1)
      throw Error("Falso positivo");
  }
  console.log("Validação integral concluída");
}
