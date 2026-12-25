import { headerSize, monthPrefix, origin, packCount, packName, packSize, partitionCount, stride, widths } from "./layout.mjs";

export function createR2Fetch(month, baseUrl = origin) {
  const dataset = new URL(`/${monthPrefix(month)}/`, baseUrl);
  return async (url, options) => {
    const match = /^https:\/\/(ativos|inativos)\.cnpjs\.workers\.dev\/(\d{3})\/(\d{2})\.bin$/.exec(url);
    const id = match ? +(match[2] + match[3]) : partitionCount;
    if (id >= partitionCount) throw new RangeError("Partição inválida");

    const pack = id % packCount;
    const base = Number(match[1] === "inativos");
    const width = widths[base];
    const start = Math.floor(id / packCount) * stride + base * widths[0];
    const end = start + width - 1;
    const size = packSize(pack);
    const res = await fetch(new URL(packName(pack), dataset), {
      ...options, redirect: "error", headers: { Range: `bytes=${start}-${end}` },
    });
    if (res.status !== 206 || res.headers.get("Content-Range") !== `bytes ${start}-${end}/${size}`) {
      await res.body?.cancel();
      throw new Error("Range R2 inválido");
    }
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength !== width) throw new Error("Bloco R2 incompleto");
    const length = new DataView(bytes).getUint32(0, true);
    if (length < 18 || length > width - headerSize) {
      throw new Error("Bloco R2 inválido");
    }
    return new Response(new Uint8Array(bytes, headerSize, length));
  };
}
