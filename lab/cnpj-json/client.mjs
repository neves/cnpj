// Browser experiment. Bundle the schema with the client, pin the URL to one release.
export function client(
  base,
  schema,
  { stride = 1024, bins = 262144, get = fetch } = {},
) {
  const fields = (table, row) =>
    row && Object.fromEntries(schema[table].map((k, i) => [k, row[i]]));
  function expand([cnpj, e, c, s, q, descricoes]) {
    return {
      cnpj,
      estabelecimento: fields("estabelecimentos", e),
      empresa: fields("empresas", c),
      simples: fields("simples", s),
      socios: q.map((p) => fields("socios", p)),
      descricoes,
    };
  }

  async function read(file, offset, size) {
    const span = offset + "-" + (offset + size - 1);
    const res = await get(base + "/" + file, {
      headers: { Range: "bytes=" + span },
      redirect: "error",
    });
    const header = res.headers.get("Content-Range");
    if (res.status !== 206 || !header?.startsWith("bytes " + span + "/")) {
      await res.body?.cancel();
      throw Error("Expected an exposed Content-Range and HTTP 206");
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength !== size) throw Error("Truncated record");
    return buf;
  }

  // Input is the full key. An exact comparison also checks the supplied DV against the snapshot.
  return async function lookup(input) {
    const key = input.toUpperCase();
    if (
      !/^(?:\d{8}[A-Z0-9]{4}\d{2}|\d{2}\.\d{3}\.\d{3}\/[A-Z0-9]{4}-\d{2})$/.test(
        key,
      )
    )
      throw TypeError("Expected a CNPJ with numeric root and check digits");
    const id = key.replace(/[.\/-]/g, "");
    if (id.slice(8, 12) !== "0001") {
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(id.slice(0, 12)),
      );
      const bin = new DataView(hash).getUint32(0) % bins;
      const response = await get(base + "/b" + bin, { redirect: "error" });
      if (response.status !== 200) throw Error("Missing branch bucket");
      const row = (await response.json()).find((r) => r[0] === id);
      return row ? expand(row) : null;
    }

    const root = +id.slice(0, 8);
    const file = "p" + (root >>> 8);
    const buf = await read(file, (root & 255) * stride, stride);
    const view = new DataView(buf);
    const tag = view.getUint32(0, true);
    if (!tag) return null;
    const body =
      tag >= 2 ** 31
        ? await read(file, tag - 2 ** 31, view.getUint32(4, true))
        : buf.slice(4, 4 + tag);
    const stream = new Blob([body])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    const row = await new Response(stream).json();
    if (row[0].slice(0, 12) !== id.slice(0, 12)) throw Error("Wrong slot");
    return row[0] === id ? expand(row) : null;
  };
}
