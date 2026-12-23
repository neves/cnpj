import { expect, test } from "bun:test";
import { criarAutocompleteCnpj } from "../lib/cnpj-autocomplete";
import { dictionary, portes } from "../lib/cnpj-autocomplete-codes";

function asset(file = 0, order = 1) {
  const main = order === 1;
  const b = Buffer.alloc(637 + (main ? 0 : 5) + 22 + 8);
  b.write("C1");
  b.writeUInt16LE(file, 2);
  b.writeUInt32LE(dictionary, 4);
  b.writeUInt16LE(2, 8);
  b.writeUInt16LE(main ? 2 : 1, 10);
  b[12] = main ? 3 : 1;
  if (!main) b.writeUIntLE(order, 637, 5);
  const start = main ? 637 : 642;
  // Two rows, dates 1 and 0 (modulo 65536), second row has the CNPJ prefix.
  b.set(
    [1, 255, 0, 255, 10, 128 + (main ? 0 : 16) + 4, 0, 0, 0, 0, 0, 0],
    start,
  );
  b.set([2, 3, 0, 0, 0, 4, 2, 2, 0, 0], start + 12);
  b.write("ABC01234", start + 22);
  return b;
}
const response = (b: Buffer) => new Response(Bun.gzipSync(b));
test("hierarchical GET, exact bitmap lookup and differential fields", async () => {
  let calls = 0;
  const get = criarAutocompleteCnpj("/base/", async (url, init) => {
    expect(url).toBe("/base/000/00.bin");
    expect(init).toEqual({ redirect: "error" });
    calls++;
    return response(asset());
  });
  expect(await get("00.000.000/0001-91")).toMatchObject({
    razao_social: "A",
    data_abertura: "1891-10-24",
    simples: null,
    mei: null,
    cep: null,
    numero: "3",
  });
  expect(await get("000200000001")).toMatchObject({
    razao_social: "00.020.000 BC",
    data_abertura: "1891-10-23",
    porte: portes.slice(0, 2),
    simples: true,
    mei: false,
    cep: "012",
    numero: "4",
  });
  expect(await get("000400000001")).toBeNull();
  expect(calls).toBe(3);
  expect(await get("00000000000190")).toBeNull();
  expect(await get("000000000000")).toBeNull();
  await expect(get("invalid")).rejects.toThrow();
  expect(calls).toBe(3);
});
test("exception keys match order and quotient, including letters", async () => {
  const get = criarAutocompleteCnpj("", async (url) => {
    expect(url).toBe("/079/19.bin");
    return response(asset(7919, 2));
  });
  expect(await get("00000000000272")).toMatchObject({
    matriz_filial: "2",
    razao_social: "00.000.000 BC",
  });
  expect(await get("000200000002")).toBeNull();
  const o = parseInt("E08G", 36);
  const alpha = criarAutocompleteCnpj(
    "",
    async () => response(asset(7919 * (o - 1) % 20000, o)),
  );
  expect(await alpha("00000000E08G12")).not.toBeNull();
});
test("transport errors, corrupt data, wrong partition and incompatible dictionary throw", async () => {
  const wrong = asset();
  wrong[4] ^= 1;
  for (
    const res of [
      new Response("bad", { status: 404 }),
      new Response("bad"),
      response(asset(1)),
      response(wrong),
      response(asset().subarray(0, -1)),
    ]
  ) {
    await expect(criarAutocompleteCnpj("", async () => res)("00000000000191"))
      .rejects.toThrow();
  }
});
