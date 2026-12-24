// Format v1. Raw field values, including the 65535 date sentinel.
export function bits(bytes) {
  let i = 0;
  return (n) => {
    let v = 0;
    while (n--) v = 2 * v + ((bytes[i >> 3] >> (i++ & 7)) & 1);
    if (i > bytes.length * 8) throw RangeError();
    return v;
  };
}

export function tables(joint, reasons, direct = false) {
  const read = bits(joint),
    reason = bits(reasons);
  const list = (n, f) => Array.from({ length: n }, f);
  const groups = direct ? 0 : read(10);
  const width = direct ? 0 : read(4);
  const centers = list(groups, () => read(16));
  read(3);
  const changes = read(16);
  const areas = [0];
  for (let i = 0; i < changes; i++) areas[read(10)] = read(7);
  for (let i = 1; i < 1000; i++) areas[i] ||= areas[i - 1];

  function tree(entries) {
    const root = [];
    let code = 0,
      prev = 0;
    for (const [length, value] of entries.sort((a, b) => a[0] - b[0])) {
      code <<= length - prev;
      prev = length;
      let node = root;
      for (let i = length - 1; i; i--) node = node[(code >> i) & 1] ||= [];
      node[code++ & 1] = value;
    }
    return (get) => {
      let node = root;
      while (typeof node !== "number") node = node[get(1)];
      return node;
    };
  }
  function field(width, prefix = false) {
    const n = read(12),
      escape = read(4) + 1;
    let value = 0;
    const entries = list(n, () => {
      value += read([4, 10, 16, 24][read(2)]);
      return [read(4) + 1, value];
    });
    const decode = tree([...entries, [escape, -1]]);
    return (get) => {
      const v = decode(get);
      return v < 0 ? get(width) : prefix ? v * 1e6 + get(20) : v;
    };
  }
  const flags = field(15),
    cnae = field(24);
  read(3);
  const zip = field(27, true);
  read(3);
  const tel = field(27, true);
  const status = tree(
    list(reason(10), () => {
      const length = reason(5),
        v = reason(10);
      return [length, reason(1) ? v + (reason(16) + 1) * 1024 : v];
    }),
  );
  return (get, root, branch) => {
    const s = status(get);
    if (!s) return null;
    if (s !== 1) {
      if (s >= 1024) return [s % 1024, (s >> 10) - 1];
      const x = get(13);
      return [s, x < 8064 ? 41296 + x : (x - 8064) * 512 + get(9)];
    }
    let date;
    if (direct || branch) {
      const x = get(15);
      date = x === 32766 ? get(16) : x === 32767 ? 65535 : x + 19655;
    } else {
      const x = get(width),
        radius = 2 ** (width - 1);
      date =
        x === 2 * radius - 1
          ? get(16)
          : centers[Math.floor((root * groups) / 1e8)] + x + 1 - radius;
    }
    const f = flags(get) ^ (branch ? 32 : 0),
      c = cnae(get),
      cep = zip(get);
    const mask = !get(1) ? 1 : !get(1) ? 0 : get(1) ? 2 : 3;
    let area = cep ? areas[Math.floor(cep / 100000)] : 0;
    function phone(bit) {
      if (!(mask & bit)) return 0;
      if (get(1)) area = get(7);
      return area * 1e8 + tel(get);
    }
    return [1, date, f, c, cep, phone(1), phone(2)];
  };
}
