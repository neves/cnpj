#pragma once
#include "bits.hpp"
// Deltas ordenados, seguidos pelo comprimento do código canônico.
struct Dict {
  unsigned char data[5120] = {};
  U pos = 0;
  void put(U v, U n) {
    assert(pos + n <= 40960 && v < (1u << n));
    while (n--) {
      data[pos / 8] |= ((v >> n) & 1) << (pos % 8);
      pos++;
    }
  }
  U get(U n) {
    assert(pos + n <= 40960);
    U v = 0;
    while (n--) {
      v = 2 * v + ((data[pos / 8] >> (pos % 8)) & 1);
      pos++;
    }
    return v;
  }
};
U widths[] = {4, 10, 16, 24};
struct Model {
  vector<U> symbols, lens;
  uint64_t cost = 0;
  U size = 0, digits = 0;
  void save(Dict *b) {
    size = 0;
    auto put = [&](U v, U n) {
      if (b)
        b->put(v, n);
      size += n;
    };
    put(symbols.size(), 12);
    put(lens.back() - 1, 4);
    U last = 0;
    for (U i = 0; i < symbols.size(); i++) {
      U d = symbols[i] - last;
      last = symbols[i];
      U k = 0;
      while (d >= (1u << widths[k]))
        k++;
      put(k, 2);
      put(d, widths[k]);
      put(lens[i] - 1, 4);
    }
  }
};
vector<Model> candidates(const vector<U> &freq, U width, U limit, U digits = 0,
                         U suffix = 0) {
  vector<U> keys;
  for (U i = 0; i < freq.size(); i++)
    if (freq[i])
      keys.push_back(i);
  sort(keys.begin(), keys.end(), [&](U a, U b) {
    return freq[a] != freq[b] ? freq[a] > freq[b] : a < b;
  });
  vector<Model> models;
  U total = accumulate(freq.begin(), freq.end(), 0u);
  for (U n = 1; n <= limit && n <= keys.size();
       n += (n < 256 ? 1 : (n < 1024 ? 4 : 16))) {
    Model m;
    m.symbols.assign(keys.begin(), keys.begin() + n);
    sort(m.symbols.begin(), m.symbols.end());
    priority_queue<pair<U, U>, vector<pair<U, U>>, greater<>> heap;
    U rest = total;
    for (U i = 0; i < n; i++) {
      U f = freq[m.symbols[i]];
      rest -= f;
      heap.emplace(f, i);
    }
    heap.emplace(rest, n);
    m.digits = digits;
    m.cost = uint64_t(rest) * width + uint64_t(total - rest) * suffix;
    vector<U> parent(2 * n + 1);
    for (U i = n + 1; i <= 2 * n; i++) {
      auto a = heap.top();
      heap.pop();
      auto b = heap.top();
      heap.pop();
      parent[a.second] = parent[b.second] = i;
      heap.emplace(a.first + b.first, i);
      m.cost += a.first + b.first;
    }
    m.lens.resize(2 * n + 1);
    for (U i = 2 * n; i-- > 0;)
      m.lens[i] = 1 + m.lens[parent[i]];
    m.lens.resize(n + 1);
    if (*max_element(m.lens.begin(), m.lens.end()) > 16)
      continue;
    m.save(nullptr);
    if (m.size <= 40960)
      models.push_back(move(m));
  }
  return models;
}
struct Canon {
  U width;
  vector<U> values, code, len;
  U first[17] = {}, base[17] = {}, count[17] = {};
  Canon(Dict &b, U w, vector<U> &lookup) : width(w) {
    U n = b.get(12), esc = b.get(4) + 1, last = 0;
    vector<pair<U, U>> entries;
    for (U i = 0; i < n; i++) {
      U k = b.get(2);
      last += b.get(widths[k]);
      entries.emplace_back(1 + b.get(4), last);
    }
    entries.emplace_back(esc, UINT_MAX);
    sort(entries.begin(), entries.end());
    for (auto [l, v] : entries)
      count[l]++;
    for (U l = 1; l <= 16; l++) {
      first[l] = 2 * (first[l - 1] + count[l - 1]);
      base[l] = base[l - 1] + count[l - 1];
    }
    assert(first[16] + count[16] == 65536);
    U fallback = 0;
    for (auto [l, v] : entries) {
      U i = values.size();
      values.push_back(v);
      code.push_back(first[l] + i - base[l]);
      len.push_back(l);
      if (v == UINT_MAX)
        fallback = i;
    }
    fill(lookup.begin(), lookup.end(), fallback);
    for (U i = 0; i < values.size(); i++)
      if (values[i] != UINT_MAX)
        lookup.at(values[i]) = i;
  }
  void put(Block &b, U i, U v) const {
    b.put(code[i], len[i]);
    if (values[i] == UINT_MAX)
      b.put(v, width);
  }
  U readCode(Block &b) const {
    U c = 0;
    for (U l = 1; l <= 16; l++) {
      c = 2 * c + b.get(1);
      if (c - first[l] < count[l]) {
        U v = values.at(base[l] + c - first[l]);
        return v;
      }
    }
    abort();
  }
};
U pow10(U n) {
  U x = 1;
  while (n--)
    x *= 10;
  return x;
}
struct Rec {
  U date, flags, cnae, cep, a, b, extra;
  uint64_t phone(U i) const {
    return (i ? b : a) + (uint64_t(extra >> (2 * i) & 3) << 32);
  }
};
using Models = vector<Model>;
void prune(Models &m) {
  sort(m.begin(), m.end(), [](auto &a, auto &b) {
    return tie(a.size, a.cost) < tie(b.size, b.cost);
  });
  uint64_t best = UINT64_MAX;
  erase_if(m, [&](auto &v) {
    if (v.cost >= best)
      return true;
    best = v.cost;
    return false;
  });
}
#include "direct.hpp"
struct BranchRow {
  U root, order;
  Rec data;
};
template <class Encode, class Verify>
uint64_t packBranches(const vector<BranchRow> &rows, Encode encode,
                      Verify verify, bool relative, bool flip = false,
                      bool joint = false) {
  struct Cost {
    U root, order, bits;
  };
  vector<Cost> costs;
  uint64_t payload = 0;
  for (auto &r : rows) {
    Block b;
    encode(b, r.data, r.root);
    payload += b.pos;
    costs.push_back({r.root, r.order, b.pos + orderBits(r.order)});
  }
  U best = UINT_MAX, N = 0, L = 0;
  for (U n = 20000; n <= 85000; n += 250) {
    vector<U> sums(n, 8);
    U q = width(99999999 / n);
    for (auto &c : costs)
      sums[bucket(c.root, c.order, n)] += q + c.bits;
    U bytes = (*max_element(sums.begin(), sums.end()) + 7) / 8;
    if (bytes <= 1024 && n * bytes < best) {
      N = n;
      L = bytes;
      best = n * bytes;
    }
  }
  assert(N);
  printf("flip=%d relative=%d payload=%llu blocks=%u length=%u bytes=%u\n",
         flip, relative, (unsigned long long)payload, N, L, best);
  vector<vector<U>> groups(N);
  for (U j = 0; j < rows.size(); j++)
    groups[bucket(rows[j].root, rows[j].order, N)].push_back(j);
  auto f = fopen(joint      ? "tmp/range-cep/joint-3-branches.bin"
                 : flip     ? "tmp/range-cep/branches-3-flip.bin"
                 : relative ? "tmp/range-cep/branches-3.bin"
                            : "tmp/range-cep/branches-3-direct-date.bin",
                 "wb");
  assert(f);
  U checked = 0, qbits = width(99999999 / N);
  for (U i = 0; i < N; i++) {
    Block b;
    auto &g = groups[i];
    b.put(g.size(), 8);
    for (auto id : g) {
      auto &r = rows[id];
      b.put(r.root / N, qbits);
      U code = shortOrder(r.order);
      b.put(code, 5);
      if (code == 31)
        b.put(r.order, 21);
      encode(b, r.data, r.root);
    }
    U end = b.pos;
    assert(end <= L * 8);
    b.pos = 0;
    assert(b.get(8) == g.size());
    set<pair<U, U>> seen;
    for (auto id : g) {
      auto &r = rows[id];
      U q = b.get(qbits), v = b.get(5) + 2;
      U order = v == 33 ? b.get(21) : v / 10 * 36 + v % 10;
      U root = q * N + (i + N - 7919ULL * (order - 1) % N) % N;
      assert(root == r.root && order == r.order &&
             seen.emplace(root, order).second);
      verify(b, r.data, root);
      checked++;
    }
    assert(end == b.pos && fwrite(b.data, 1, L, f) == L);
  }
  assert(!fclose(f) && checked == 1350380);
  printf("%u OK\n", checked);
  return payload;
}

template <class Run>
void withCodec(Dict &input, U bytes, bool combined, bool predict, bool ddd,
               vector<U> &fc, vector<U> &cc, vector<U> &zc, vector<U> &pc,
               Run run) {
  bool relative = combined;
  U flagMask = 0;
  U dateWidth = 0, span = 1;
  vector<U> centers;
  if (combined) {
    U n = input.get(10);
    dateWidth = input.get(4);
    span = 100000000 / n;
    while (n--)
      centers.push_back(input.get(16));
  }
  vector<U> prediction;
  U divisor = 1;
  if (predict) {
    U digits = input.get(3), n = input.get(16);
    divisor = pow10(8 - digits);
    prediction.resize(pow10(digits));
    while (n--) {
      U start = input.get(width(prediction.size() - 1));
      prediction.at(start) = input.get(7);
    }
    for (U i = 1; i < prediction.size(); i++)
      if (!prediction[i])
        prediction[i] = prediction[i - 1];
  }
  auto expected = [&](U cep) { return cep ? prediction[cep / divisor] : 0u; };
  Canon flags(input, 15, fc), cnaes(input, 24, cc);
  U zd = input.get(3);
  zc.resize(pow10(zd));
  Canon zip(input, 27, zc);
  U pd = input.get(3);
  pc.resize(pow10(pd));
  Canon tel(input, predict ? 27 : 34, pc);
  assert((input.pos + 7) / 8 == bytes);
  if (ddd)
    printf("DDD11 %u bits\n", tel.len[pc[11]]);
  U zdv = pow10(8 - zd), pdv = pow10((predict ? 8 : 10) - pd),
    zs = width(zdv - 1), ps = width(pdv - 1);
  auto put = [&](Block &b, const Canon &t, U j, uint64_t v, U div, U suffix) {
    b.put(t.code[j], t.len[j]);
    if (t.values[j] == UINT_MAX) {
      if (t.width == 34)
        b.put(v >> 32, 2);
      b.put(U(v), min(t.width, 32u));
    } else
      b.put(v % div, suffix);
  };
  auto get = [](Block &b, const Canon &t, U div, U suffix) -> uint64_t {
    U p = t.readCode(b);
    if (p != UINT_MAX)
      return uint64_t(p) * div + b.get(suffix);
    uint64_t hi = t.width == 34 ? b.get(2) : 0;
    return (hi << 32) + b.get(min(t.width, 32u));
  };
  auto encode = [&](Block &b, const Rec &r, U root) {
    if (relative) {
      int delta = int(r.date) - int(centers[root / span]);
      int radius = 1 << (dateWidth - 1);
      if (abs(delta) < radius)
        b.put(delta + radius - 1, dateWidth);
      else {
        b.put(2 * radius - 1, dateWidth);
        b.put(r.date, 16);
      }
    } else
      b.putDate(r.date);
    flags.put(b, fc[r.flags ^ flagMask], r.flags ^ flagMask);
    cnaes.put(b, cc[r.cnae], r.cnae);
    put(b, zip, zc[r.cep / zdv], r.cep, zdv, zs);
    if (combined) {
      if (r.phone(1))
        b.put(r.phone(0) ? 6 : 7, 3);
      else if (r.phone(0))
        b.put(0, 1);
      else
        b.put(2, 2);
    }
    for (U k = 0; k < 2; k++) {
      auto v = r.phone(k);
      if (!combined)
        b.put(!!v, 1);
      if (v) {
        if (predict) {
          U area = v / 100000000;
          bool mismatch =
              area != (combined && k && r.phone(0) ? r.phone(0) / 100000000
                                                   : expected(r.cep));
          b.put(mismatch, 1);
          if (mismatch)
            b.put(area, 7);
          v %= 100000000;
        }
        put(b, tel, pc[v / pdv], v, pdv, ps);
      }
    }
  };
  auto verify = [&](Block &b, const Rec &r, U root) {
    if (relative) {
      U code = b.get(dateWidth), radius = 1u << (dateWidth - 1);
      U day = code == 2 * radius - 1 ? b.get(16)
                                     : centers[root / span] + code + 1 - radius;
      assert(day == r.date);
    } else
      assert(b.getDate() == r.date);
    assert(get(b, flags, 1, 0) == (r.flags ^ flagMask) &&
           get(b, cnaes, 1, 0) == r.cnae);
    U cep = get(b, zip, zdv, zs);
    assert(cep == r.cep);
    U mask = 0, firstArea = 0;
    if (combined)
      mask = !b.get(1) ? 1 : !b.get(1) ? 0 : b.get(1) ? 2 : 3;
    for (U k = 0; k < 2; k++) {
      uint64_t v = 0;
      if (combined ? (mask >> k & 1) : b.get(1)) {
        if (predict)
          v = uint64_t(b.get(1)    ? b.get(7)
                       : firstArea ? firstArea
                                   : expected(cep)) *
              100000000;
        if (combined && !k)
          firstArea = v / 100000000;
        v += get(b, tel, pdv, ps);
      }
      assert(v == r.phone(k));
    }
  };

  run(encode, verify, relative, centers, span, dateWidth, flagMask);
}
