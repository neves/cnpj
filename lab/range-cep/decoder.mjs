import { bits, tables } from "./reader.mjs";
import { payload } from "./pages.mjs";
export function scan({ layout: [version, N, M, width, split], dict }) {
  if (version !== 1) throw RangeError();
  const read = tables(dict.subarray(0, split), dict.subarray(split));
  return (bytes, i, branch, visit) => {
    const g = bits(payload(bytes));
    if (!branch) {
      let mask;
      for (let r = i, j = 0; r < 1e8; r += N, j++) {
        if (!(j % 8)) mask = g(1) ? g(8) : g(1) * 255;
        if ((mask >> (j % 8)) & 1) visit(r, -1, read(g, r, false));
      }
    } else
      for (let n = g(8); n--;) {
        const q = g(width),
          k = g(1) ? g(5) || g(21) : 0,
          mask = g(2);
        const r = q * M + ((i + M - ((7919 * (k + 1)) % M)) % M);
        for (let j = 0; j < 2; j++)
          if ((mask >> j) & 1) visit(r, k * 2 + j, read(g, r, true));
      }
  };
}
