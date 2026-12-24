import { validate } from "./validate.mjs";
import { scan } from "./decoder.mjs";
export { validate };

export function criarClienteCnpj(month, source = month.url) {
  const [, N, M] = month.layout;
  const lookup = scan(month);
  return async (id) => {
    if (!validate(id)) return null;
    const root = +id.slice(0, 8),
      order = id.slice(8, 12);

    const key = (+order || 1e4 + parseInt(order, 36)) - 2,
      branch = key >= 0;
    const i = branch ? (root + 7919 * ((key >> 1) + 1)) % M : root % N;
    const start = (i + (branch ? N + 1 : 0)) * 512;
    let response;
    if (source instanceof Blob) {
      if (source.size !== month.size) throw RangeError();
      response = source.slice(start, start + 1024);
    } else {
      const range = start + "-" + (start + 1023);
      const res = await fetch(source, {
        redirect: "error",
        headers: { Range: "bytes=" + range },
      });
      const h = res.headers.get("Content-Range");
      if (
        res.status !== 206 ||
        (h && h !== "bytes " + range + "/" + month.size)
      ) {
        await res.body?.cancel();
        throw Error();
      }
      response = res;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    let result = null;
    lookup(bytes, i, branch, (r, k, row) => {
      if (r === root && k === key) result = row;
    });
    return result;
  };
}
