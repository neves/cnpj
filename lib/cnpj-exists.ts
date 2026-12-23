export function criarClienteCnpj(
  url: string,
  obter: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const branches = url.replace(
    /cnpj(-ativas)\.bitmap$|[^/]*$/,
    "filiais$1.bin",
  );

  async function read(file: string, start: number, length: number) {
    const range = `${start}-${start + length - 1}`;
    const response = await obter(file, {
      redirect: "error",
      headers: { Range: "bytes=" + range },
    });
    const header = response.headers.get("Content-Range");
    if (
      response.status !== 206 ||
      (header && !header.startsWith("bytes " + range + "/"))
    ) {
      await response.body?.cancel();
      throw Error();
    }
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length !== length) throw Error();
    return data;
  }

  return {
    async exists(cnpj: string): Promise<boolean> {
      if (
        !cnpj.match(
          /^(\d{8}(\d{4}(\d\d)?)?|\d\d\.\d{3}\.\d{3}(\/\d{4}-\d\d)?)$/,
        )
      )
        throw TypeError();
      const digits = cnpj.replace(/\D/g, "");
      for (let i = 12; i < digits.length; i++) {
        let sum = 0;
        for (let j = i; j--;) sum += +digits[j] * (2 + ((i - j - 1) % 8));
        if (((sum * 10) % 11) % 10 !== +digits[i]) return false;
      }
      const root = +digits.slice(0, 8);
      const order = +(digits.slice(8, 12) || 1);

      if (order < 2)
        return !!(
          order && (await read(url, root >> 3, 1))[0] & (1 << (root & 7))
        );

      const [start, end] = new Uint32Array(
        (await read(branches, ((root / 1000) | 0) * 4, 8)).buffer,
      );
      const length = end - start;
      if (start < 400004 || length < 0 || length % 3) throw Error();
      const data = length ? await read(branches, start, length) : [];
      const target = +digits.slice(5, 12);
      for (let i = 0; i < length; i += 3)
        if (data[i] + data[i + 1] * 256 + data[i + 2] * 65536 === target)
          return true;
      return false;
    },
  };
}
