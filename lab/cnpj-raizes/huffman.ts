import { abrir } from "./indice";
import { lerCampos } from "../../lib/cnpjs/binario";

function mapear(nome: string) {
  const m = Bun.mmap(nome, { shared: false });
  return Buffer.from(m.buffer, m.byteOffset, m.byteLength);
}

// Leitura MSB primeiro. A janela pode chegar ao bloco seguinte,
// mas somente os bits efetivamente consumidos contam para o limite.
class Bits {
  base = 0;
  pos = 0;
  fim = 0;
  constructor(readonly b: Buffer) {}
  janela() {
    const p = this.base + (this.pos >>> 3),
      s = this.pos & 7,
      b = this.b;
    const x = (b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!;
    return ((x << s) | (b[p + 4]! >>> (8 - s))) >>> 0;
  }
  ler(n: number) {
    const v = this.janela() >>> (32 - n);
    this.pos += n;
    return v;
  }
}

function canonica(lengths: Buffer, largura: number) {
  const count = new Uint32Array(33),
    first = new Float64Array(33),
    base = new Uint32Array(33);
  const ordem = new Uint32Array(lengths.length);
  const rapido = new Uint32Array(1 << largura);
  let max = 0;
  for (const d of lengths) {
    if (d > 32) throw Error("Comprimento inválido");
    if (d) {
      count[d] = count[d]! + 1;
      max = Math.max(max, d);
    }
  }
  for (let i = 1; i <= max; i++) {
    first[i] = (first[i - 1]! + count[i - 1]!) * 2;
    base[i] = base[i - 1]! + count[i - 1]!;
    if (first[i]! + count[i]! > 2 ** i) throw Error("Tabela inválida");
  }
  const cursor = base.slice();
  for (let id = 0; id < lengths.length; id++) {
    const d = lengths[id]!;
    if (!d) continue;
    const offset = cursor[d]!;
    ordem[offset] = id;
    cursor[d] = offset + 1;
    if (d <= largura) {
      const code = first[d]! + offset - base[d]!;
      rapido.fill(
        id * 64 + d,
        code << (largura - d),
        (code + 1) << (largura - d),
      );
    }
  }
  return (bits: Bits) => {
    const x = bits.janela(),
      v = rapido[x >>> (32 - largura)]!;
    if (v) {
      bits.pos += v & 63;
      return v >>> 6;
    }
    for (let d = largura + 1; d <= max; d++) {
      const j = (x >>> (32 - d)) - first[d]!;
      if (j >= 0 && j < count[d]!) {
        bits.pos += d;
        return ordem[base[d]! + j]!;
      }
    }
    throw Error("Código Huffman inválido");
  };
}

// C032 compartilha o vocabulário entre número, palavras e frases inteiras.
type Fabrica = (lengths: Buffer) => ReturnType<typeof canonica>;
function enderecos(b: Buffer, p: number, tabela: Fabrica) {
  const raiz = tabela(b.subarray(p, p + 256)),
    telefone = tabela(b.subarray(p + 256, p + 512));
  p += 512;
  const qtd = b.readUInt32BE(p);
  p += 4;
  const palavras = [""];
  for (let i = 0; i < qtd; i++) {
    const len = b[p++]!;
    palavras.push(b.toString("utf8", p, p + len));
    p += len;
  }
  const contexto = new Uint8Array(qtd + 1);
  for (let i = 1; i <= 64; i++) {
    contexto[b.readUIntBE(p, 3)] = i;
    p += 3;
  }
  const n = 2 * (qtd + 1);
  const arvores = Array.from({ length: 69 }, (_, j) => {
    if (j >= 3 && b[p++]) {
      const lens = Buffer.alloc(n),
        count = b.readUInt32BE(p);
      p += 4;
      for (let i = 0; i < count; i++, p += 4)
        lens[b.readUIntBE(p, 3)] = b[p + 3]!;
      return tabela(lens);
    }
    p += n;
    return tabela(b.subarray(p - n, p));
  });
  const literal = tabela(b.subarray(p, p + 257)),
    buf = Buffer.alloc(255);
  function texto(bits: Bits, id: number) {
    if (id) return palavras[id]!;
    let len = 0;
    for (;;) {
      const c = literal(bits);
      if (!c) return buf.toString("utf8", 0, len);
      if (len >= 255) throw Error("Literal longo");
      buf[len++] = c - 1;
    }
  }
  const numeros: string[] = [],
    complementos: string[] = [];
  // Classifica cada entrada uma vez ao abrir o arquivo.
  function classe(s: string) {
    return s === "S/N" ? 1 : /^[0-9]+$/.test(s) ? 67 : 68;
  }
  const classes = Uint8Array.from(palavras, classe);
  function carregar(
    bits: Bits,
    tam: number,
    alvo: number,
    indice: Uint16Array | null,
    base: number,
  ) {
    const salto = indice && alvo >= 0;
    const inicio = salto ? alvo & ~7 : 0;
    if (indice && salto) bits.pos = indice[base + (inicio >>> 3)]!;
    for (let i = inicio; i < (salto ? alvo + 1 : tam); i++) {
      if (indice && alvo === -2 && !(i & 7))
        indice[base + (i >>> 3)] = bits.pos;
      const guardar = alvo === -1 || alvo === i;
      const num = arvores[0]!(bits) >>> 1;
      const numero = texto(bits, num);
      if (guardar) numeros[i] = numero;
      let arv = num ? classes[num]! : classe(numero);
      let comp = "";
      for (;;) {
        const s = arvores[arv]!(bits),
          id = s >>> 1;
        if (guardar) comp += texto(bits, id);
        else if (!id)
          while (literal(bits) !== 0) {
            if (bits.pos >= bits.fim) throw Error("Literal truncado");
          }
        if (s & 1) break;
        if (bits.pos >= bits.fim) throw Error("Complemento truncado");
        if (guardar) comp += " ";
        arv = 2 + contexto[id]!;
      }
      if (guardar) complementos[i] = comp;
    }
  }
  return { p: p + 257, raiz, telefone, numeros, complementos, carregar };
}

// X008 acrescenta 11 colunas antes do conteúdo original de cada bloco.
// O telefone secundário usa duas colunas para o prefixo e o sufixo.
function extensao(
  b: Buffer,
  p: number,
  n: number,
  completo: boolean,
  tabela: Fabrica,
) {
  const tamanho = completo ? 32 : 8;
  const colunas = Array.from({ length: 11 }, (_, j) => {
    const omitir = completo && j === 8;
    const count = omitir ? 0 : b.readUInt32BE(p);
    if (!omitir) p += 4;
    const lengths = Buffer.alloc(count);
    const valores: string[] = [];
    for (let k = 0; k < count; k++) {
      const len = b.readUInt16BE(p);
      p += 2;
      valores.push(b.toString(j >= 9 ? "latin1" : "utf8", p, p + len));
      p += len;
      lengths[k] = b[p++]!;
    }
    const simbolo = tabela(lengths);
    const moda = j === 8 ? 0 : b.readUInt32BE(p);
    const mascara = j === 8 ? null : tabela(b.subarray(p + 4, p + 260));
    if (mascara) p += 260;
    return {
      simbolo,
      moda,
      mascara,
      valores,
      lengths,
      ids: new Uint32Array(tamanho),
    };
  });
  const dias: string[] = [],
    porData = new Map<string, number>();
  for (let i = 0; i < 65535; i++) {
    const s = new Date(Date.UTC(1890, 0, 1 + i))
      .toISOString()
      .slice(0, 10)
      .replaceAll("-", "");
    dias.push(s);
    porData.set(s, i);
  }
  const end = completo ? enderecos(b, p, tabela) : null;
  const telefones = new Uint8Array(4);
  // Quatro posições de endereço e o início do núcleo, em bits relativos ao bloco.
  let indice: Uint16Array | null = null;
  function indexar(v: Uint16Array | null) {
    indice = v;
  }
  function carregar(bits: Bits, bloco: number, alvo: number) {
    const tam = Math.min(tamanho, n - bloco * tamanho);
    const salto = indice && alvo >= 0;
    const base = bloco * 5;
    for (let k = 0; k < (salto ? alvo + 1 : tam); k += 8) {
      const raiz = end?.raiz(bits) ?? 0;
      telefones[k / 8] = end?.telefone(bits) ?? 0;
      for (let j = 0; j < 11; j++) {
        if (end && j === 8) continue;
        const c = colunas[j]!,
          m = c.mascara ? c.mascara(bits) : 255;
        const repetir = j === 1 || (j >= 4 && j <= 7) ? raiz : 0;
        for (let i = 0; i < 8 && i + k < tam; i++)
          c.ids[k + i] =
            (repetir >> i) & 1
              ? c.ids[k + i - 1]!
              : (m >> i) & 1
                ? c.simbolo(bits)
                : c.moda;
      }
    }
    end?.carregar(bits, tam, alvo, indice, base);
    if (indice && salto) bits.pos = indice[base + 4]!;
    const sobra = (8 - (bits.pos % 8)) % 8;
    bits.pos += sobra;
    if (indice && alvo === -2) {
      if (bits.pos > 65535) throw Error("Extensão acima de 16 bits");
      indice[base + 4] = bits.pos;
    }
    if (bits.pos >= bits.fim) throw Error("Extensão truncada");
    return sobra;
  }
  const v: string[] = Array(11);
  function resolver(i: number, out: Buffer) {
    for (let j = 0; j < 11; j++) {
      const c = colunas[j]!;
      const s =
        end && j === 8 ? end.numeros[i % 32]! : c.valores[c.ids[i % tamanho]!]!;
      if (j >= 3 && j <= 7 && (s[0] === "A" || s[0] === "R")) {
        const ref =
          s[0] === "A"
            ? out.readUInt16BE(5)
            : j <= 4
              ? out.readUInt16BE(18)
              : porData.get(v[j === 7 ? 5 : 4]!);
        if (ref === undefined) throw Error("Referência ausente");
        v[j] = dias[ref + Number(s.slice(1))]!;
      } else v[j] = s;
    }
    return v;
  }
  function campos(i: number, out: Buffer) {
    const a = resolver(i, out);
    function data(j: number) {
      const s = a[j]!;
      return !s || s === "0"
        ? null
        : /^\d{8}$/.test(s)
          ? s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6)
          : s;
    }
    const pref = Buffer.from(a[9]!, "latin1");
    const fim = 1 + pref[0]!;
    return {
      motivoSituacaoCadastral: a[0]!.padStart(2, "0"),
      qualificacaoResponsavel: a[1] ? a[1].padStart(2, "0") : null,
      situacaoEspecial: a[2] || null,
      dataSituacaoEspecial: data(3),
      dataOpcaoSimples: data(4),
      dataExclusaoSimples: data(5),
      dataOpcaoMei: data(6),
      dataExclusaoMei: data(7),
      numero: a[8] || null,
      ...(end ? { complemento: end.complementos[i % 32] || null } : {}),
      ddd2: pref.toString("utf8", 1, fim) || null,
      telefone2:
        Buffer.concat([
          pref.subarray(fim),
          Buffer.from(a[10]!, "latin1"),
        ]).toString("utf8") || null,
    };
  }
  function verificador() {
    const ids = mapear("tmp/h008-simbolos.bin");
    const d = mapear("tmp/h008-valores.bin");
    let off = 0;
    function inteiro() {
      const x = d.readUInt32LE(off);
      off += 4;
      return x;
    }
    const orig = Array.from({ length: 11 }, (_, j) =>
      Array.from({ length: inteiro() }, () => {
        const len = inteiro();
        off += len;
        return d.toString(j >= 9 ? "latin1" : "utf8", off - len, off);
      }),
    );
    const comp = end ? mapear("tmp/complementos.bin") : null;
    let pos = 0;
    function normal(s: string) {
      return s.replace(/^ +| +$/g, "").replace(/  +/g, " ");
    }
    if (end)
      orig[8] = orig[8]!.map((s) =>
        /^(SN|SNUM|SNUMERO|SEMNUMERO|SEMNUM|SNR|SNO|SNRO)$/.test(
          s.replace(/[^a-zA-Z0-9]/g, "").toUpperCase(),
        )
          ? "S/N"
          : normal(s),
      );
    return (i: number, out: Buffer) => {
      if (comp && end) {
        const len = comp[pos++]!;
        if (
          normal(comp.toString("utf8", pos, pos + len)) !==
          end.complementos[i % 32]
        )
          throw Error("Complemento divergente " + i);
        pos += len;
      }
      const row = resolver(i, out);
      for (let j = 0; j < 11; j++) {
        const id = ids.readUInt32LE(i * 44 + j * 4);
        if (row[j] !== orig[j]![id])
          throw Error("Campo divergente " + [i, j, row[j], orig[j]![id]]);
      }
    };
  }
  return {
    indexar,
    offsets: end?.p ?? p,
    telefones,
    carregar,
    campos,
    verificador,
    colunas,
    numero: colunas[8]!,
  };
}

export function caminhoHuffman(tamanho = "8") {
  if (tamanho === "c032") return "tmp/cnpjs-c032.bin";
  if (tamanho === "x008") return "tmp/cnpjs-x008.bin";
  if (!["4", "8", "16", "32", "64"].includes(tamanho))
    throw Error("Tamanho de bloco inválido");
  return "tmp/cnpjs-huffman" + (tamanho === "32" ? "" : "-" + tamanho) + ".bin";
}
export function abrirHuffman(b = mapear(caminhoHuffman()), largura = 12) {
  if (![12, 14, 16, 18].includes(largura)) throw Error("Largura inválida");
  let bytesTabelas = 0;
  function tabela(lengths: Buffer) {
    const bits = lengths.length > 4096 ? largura : 12;
    bytesTabelas += 4 * (1 << bits);
    return canonica(lengths, bits);
  }
  const completo = b.toString("ascii", 15312937, 15312941) === "C032";
  const { buscar, inicio, quantidade: n } = abrir(b, true, completo);
  const assinatura = b.toString("ascii", inicio, inicio + 4);
  const tamanho = Number(assinatura.slice(1));
  if (
    assinatura !== "C032" &&
    assinatura !== "X008" &&
    !/^H0(04|08|16|32|64)$/.test(assinatura)
  )
    throw Error("Formato inválido");
  const ceps = inicio + 20,
    grupos = ceps + b.readUInt32BE(inicio + 4);
  const datas =
    grupos + b.readUInt32BE(inicio + 8) + b.readUInt32BE(inicio + 12);
  const copia = b.readUInt32BE(inicio + 16) / 2;
  let p = datas + 2 * copia;
  function carregar(tam: number) {
    const ini = p;
    p += tam;
    return tabela(b.subarray(ini, p));
  }
  const grupo = carregar(b.readUInt32BE(inicio + 8) / 4),
    cep = carregar((grupos - ceps) / 4),
    delta = carregar(65536),
    situacao = carregar(copia + 1);
  const extras =
    completo || assinatura === "X008"
      ? extensao(b, p + 10001, n, completo, tabela)
      : null;
  const offsets = extras?.offsets ?? p + 10001,
    blocos = Math.ceil(n / tamanho);
  if (b.readUInt32BE(offsets) !== offsets + blocos * 4)
    throw Error("Índice inválido");
  const bits = new Bits(b);
  let dia = 0,
    anterior = 0;
  function iniciar(bloco: number, alvo = -1) {
    const off = offsets + 4 * bloco;
    bits.base = b.readUInt32BE(off);
    bits.pos = 0;
    bits.fim =
      ((bloco + 1 < blocos ? b.readUInt32BE(off + 4) : b.length) - bits.base) *
      8;
    if (bits.fim > (b.length - bits.base) * 8 || bits.pos >= bits.fim)
      throw Error("Bloco inválido");
    return extras?.carregar(bits, bloco, alvo);
  }
  function ler(i: number, out?: Buffer) {
    dia = i % tamanho ? (dia + delta(bits)) & 65535 : bits.ler(16);
    const s = situacao(bits),
      g = grupo(bits),
      c = cep(bits);
    const repetir =
      completo && (extras!.telefones[(i % 32) >>> 3]! >> (i % 8)) & 1;
    const tem = repetir ? 0 : bits.ler(1);
    // Só uma cópia no próximo registro precisa do telefone intermediário.
    if (
      !out &&
      (!completo ||
        i % 32 === 31 ||
        !((extras!.telefones[((i + 1) % 32) >>> 3]! >> ((i + 1) % 8)) & 1))
    ) {
      if (tem) {
        const escape = bits.ler(1);
        bits.pos += escape ? 35 : 28;
      }
      if (bits.pos > bits.fim) throw Error("Bloco truncado");
      return;
    }
    let ddd = -1,
      local = 0;
    if (tem) {
      if (bits.ler(1)) ddd = bits.ler(7);
      local = bits.ler(28);
    }
    if (bits.pos > bits.fim) throw Error("Bloco truncado");

    const endereco = b.readUInt32BE(ceps + 4 * c),
      v = b.readUInt32BE(grupos + 4 * g);
    const cnae = v >>> 16;
    if (tem && ddd < 0)
      ddd = b[p + Math.min(10000, Math.floor(endereco / 10000))]!;
    const fone = repetir ? anterior : tem ? ddd * 200000000 + local + 1 : 0;
    anterior = fone;
    if (!out) return;
    out.writeUInt16BE(dia, 5);
    out[7] = v & 255;
    out.writeUInt32BE((cnae >>> 6) * 2 ** 27 + endereco, 8);
    out.writeUIntBE((cnae & 63) * 2 ** 34 + fone, 12, 5);
    out[17] = (v >>> 8) & 255;
    out.writeUInt16BE(s === copia ? dia : b.readUInt16BE(datas + 2 * s), 18);
  }
  function consultar(k: number) {
    const i = buscar(k);
    if (i < 0) return null;
    iniciar(Math.floor(i / tamanho), i % tamanho);
    for (let j = i - (i % tamanho); j < i; j++) ler(j);
    const out = Buffer.alloc(20);
    ler(i, out);
    return { indice: i, ...lerCampos(out, 0), ...extras?.campos(i, out) };
  }
  function validar(origem: Buffer, folgas?: Uint8Array) {
    const conferir = extras?.verificador();
    if (folgas && folgas.length !== blocos)
      throw Error("Número de blocos incorreto");
    if (origem.length !== 20 * n) throw Error("Quantidade incorreta");
    const out = Buffer.alloc(20);
    for (let i = 0; i < n; i++) {
      if (i % tamanho === 0) iniciar(i / tamanho);
      ler(i, out);
      if (i % tamanho === tamanho - 1 || i + 1 === n) {
        if (bits.fim - bits.pos >= 8) throw Error("Sobra no bloco");
        if (folgas) folgas[Math.floor(i / tamanho)] = bits.fim - bits.pos;
      }
      conferir?.(i, out);
      const pos = i * 20;
      if (buscar(origem.readUIntBE(pos, 5)) !== i)
        throw Error("Posição incorreta: " + i);
      for (let j = 5; j < 20; j++)
        if (out[j] !== origem[pos + j]) throw Error("Divergência: " + [i, j]);
    }
    console.log({ validados: n, blocos });
  }
  function extrairNumeros() {
    if (!extras || completo) throw Error("Requer X008");
    const { valores, lengths, ids } = extras.numero;
    const posicoes = new Uint32Array(n);
    const livres = new Uint8Array(blocos);
    for (let bloco = 0; bloco < blocos; bloco++) {
      let total = iniciar(bloco)!;
      for (let j = 0; j < 8 && bloco * 8 + j < n; j++) {
        const id = ids[j]!;
        posicoes[bloco * 8 + j] = id;
        total += lengths[id]!;
      }
      if (total > 255) throw Error("Contagem excedida");
      livres[bloco] = total;
    }
    return { valores, posicoes, livres };
  }
  // Mede os bits da extensão sem número, mantendo as máscaras originais.
  function medirExtensao() {
    if (!extras || completo) throw Error("Requer X008");
    const outros = new Uint16Array(blocos);
    const copia = new Uint8Array(n);
    const campos = [1, 4, 5, 6, 7].map((j) => extras.colunas[j]!);
    const anteriores = campos.map(() => -1);
    for (let bloco = 0; bloco < blocos; bloco++) {
      const sobra = iniciar(bloco)!;
      let total = bits.pos - sobra;
      for (let j = 0; j < 8 && bloco * 8 + j < n; j++) {
        total -= extras.numero.lengths[extras.numero.ids[j]!]!;
        let iguais = true,
          custo = 0;
        for (let k = 0; k < campos.length; k++) {
          const c = campos[k]!,
            id = c.ids[j]!;
          if (anteriores[k] !== id) iguais = false;
          anteriores[k] = id;
          if (id !== c.moda) custo += c.lengths[id]!;
        }
        if (iguais) copia[bloco * 8 + j] = custo;
      }
      if (total < 0 || total > 65535)
        throw Error("Tamanho de extensão inválido");
      outros[bloco] = total;
    }
    return { outros, copia };
  }
  function prepararIndice(destino?: Uint16Array) {
    if (!completo || !extras) throw Error("Requer C032");
    const indice = destino ?? new Uint16Array(blocos * 5);
    if (indice.length !== blocos * 5)
      throw Error("Tamanho de índice incorreto");
    extras.indexar(indice);
    try {
      for (let i = 0; i < blocos; i++) iniciar(i, -2);
    } catch (e) {
      extras.indexar(null);
      throw e;
    }
    return indice.byteLength;
  }
  return {
    prepararIndice,
    usarIndice(indice: Uint16Array) {
      if (!completo || !extras || indice.length !== blocos * 5)
        throw Error("Índice incompatível");
      extras.indexar(indice);
    },
    bytesTabelas,
    buscar,
    consultar,
    n,
    validar,
    extrairNumeros,
    medirExtensao,
  };
}
if (import.meta.main) {
  const h = abrirHuffman(
    mapear(caminhoHuffman(Bun.argv[Bun.argv[2] === "buscar" ? 4 : 3])),
  );
  if (Bun.argv[2] === "validar") h.validar(mapear("data/cnpjs.bin"));
  else if (Bun.argv[2] === "buscar" && /^\d{12}$/.test(Bun.argv[3] ?? ""))
    console.log(h.consultar(Number(Bun.argv[3])));
  else throw Error("Use validar ou buscar com os 12 dígitos de raiz e ordem");
}
