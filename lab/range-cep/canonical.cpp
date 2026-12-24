#include "bits.hpp"
// Deltas ordenados, seguidos pelo comprimento do código canônico.
U widths[] = {4, 10, 16, 24};
struct Model {
  vector<U> symbols, lens;
  uint64_t cost = 0;
  U size = 0;
  void save(Block *b) {
    size = 0;
    auto put = [&](U v, U n) {
      if (b)
        b->put(v, n);
      size += n;
    };
    put(symbols.size(), 10);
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
vector<Model> candidates(const vector<U> &freq, U width, U limit) {
  vector<U> keys;
  for (U i = 0; i < freq.size(); i++)
    if (freq[i])
      keys.push_back(i);
  sort(keys.begin(), keys.end(), [&](U a, U b) {
    return freq[a] != freq[b] ? freq[a] > freq[b] : a < b;
  });
  vector<Model> models;
  U total = accumulate(freq.begin(), freq.end(), 0u);
  for (U n = 1; n <= limit && n < keys.size(); n++) {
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
    m.cost = uint64_t(rest) * width;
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
    if (m.size <= 8192)
      models.push_back(move(m));
  }
  return models;
}
struct Canon {
  U width;
  vector<U> values, code, len;
  U first[17] = {}, base[17] = {}, count[17] = {};
  Canon(Block &b, U w, vector<U> &lookup) : width(w) {
    U n = b.get(10), esc = b.get(4) + 1, last = 0;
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
  U get(Block &b) const {
    U c = 0;
    for (U l = 1; l <= 16; l++) {
      c = 2 * c + b.get(1);
      if (c - first[l] < count[l]) {
        U v = values.at(base[l] + c - first[l]);
        return v == UINT_MAX ? b.get(width) : v;
      }
    }
    abort();
  }
};
struct Record {
  U date, flags, cnae, cep, a, b, extra;
};
int main() {
  vector<U> index(100000000), fc(32768), cc(10000000);
  vector<Record> rows;
  rows.reserve(27601301);
  each([&](Row r) {
    if (r.status || r.o != 1)
      return;
    assert(!index[r.root]);
    rows.push_back({r.date, r.flags, r.cnae, r.cep, r.a, r.b, r.extra});
    index[r.root] = rows.size();
    fc[r.flags]++;
    cc[r.cnae]++;
  });
  assert(rows.size() == 27601301);
  Block dict;
  auto a = candidates(fc, 15, 128), c = candidates(cc, 24, 600);
  Model *f1 = nullptr, *f2 = nullptr;
  uint64_t minCost = UINT64_MAX;
  for (auto &x : a)
    for (auto &y : c)
      if (x.size + y.size <= 8192 && x.cost + y.cost < minCost) {
        f1 = &x;
        f2 = &y;
        minCost = x.cost + y.cost;
      }
  assert(f1 && f2);
  f1->save(&dict);
  f2->save(&dict);
  U bytes = (dict.pos + 7) / 8;
  printf("flags %zu cnaes %zu dict %u bits %u payload %llu\n",
         f1->symbols.size(), f2->symbols.size(), bytes, dict.pos,
         (unsigned long long)minCost);
  fflush(stdout);
  auto f = fopen("tmp/range-cep/canonical.dict", "wb");
  assert(f && fwrite(dict.data, 1, bytes, f) == bytes && !fclose(f));
  Block input;
  f = fopen("tmp/range-cep/canonical.dict", "rb");
  assert(f && fread(input.data, 1, bytes, f) == bytes && !fclose(f));
  Canon flags(input, 15, fc), cnaes(input, 24, cc);
  assert(input.pos == dict.pos);
  vector<unsigned char> lengths(index.size());
  auto encode = [&](Block &b, const Record &r) {
    b.putDate(r.date);
    flags.put(b, fc[r.flags], r.flags);
    cnaes.put(b, cc[r.cnae], r.cnae);
    b.put(r.cep, 27);
    for (U k = 0; k < 2; k++) {
      U lo = k ? r.b : r.a, hi = r.extra >> (k * 2) & 3;
      b.put(!!(lo || hi), 1);
      if (lo || hi) {
        b.put(hi, 2);
        b.put(lo, 32);
      }
    }
  };
  auto verify = [&](Block &b, const Record &r) {
    assert(b.getDate() == r.date);
    assert(flags.get(b) == r.flags && cnaes.get(b) == r.cnae &&
           b.get(27) == r.cep);
    for (U k = 0; k < 2; k++) {
      U lo = 0, hi = 0;
      if (b.get(1)) {
        hi = b.get(2);
        lo = b.get(32);
      }
      assert(lo == (k ? r.b : r.a) && hi == (r.extra >> (2 * k) & 3));
    }
  };
  for (U x = 0; x < index.size(); x++)
    if (index[x]) {
      auto &r = rows[index[x] - 1];
      Block b;
      encode(b, r);
      lengths[x] = b.pos;
    }
  U best = UINT_MAX, N = 0, L = 0;
  for (U n = 400000; n <= 750000; n += 1000) {
    vector<U> s(n);
    for (U i = 0; i < index.size(); i += n) {
      U len = min<U>(n, index.size() - i);
      for (U j = 0; j < len; j++)
        s[j] += 1 + lengths[i + j];
    }
    U bytes = (*max_element(s.begin(), s.end()) + 7) / 8;
    if (bytes <= 1024 && n * bytes < best) {
      best = n * bytes;
      N = n;
      L = bytes;
      printf("%u %u %u\n", N, L, best);
      fflush(stdout);
    }
  }
  assert(N);
  f = fopen("tmp/range-cep/canonical.bin", "wb");
  assert(f);
  U verified = 0;
  for (U i = 0; i < N; i++) {
    Block b;
    for (U x = i; x < index.size(); x += N) {
      b.put(!!index[x], 1);
      if (index[x])
        encode(b, rows[index[x] - 1]);
    }
    U end = b.pos;
    assert(end <= 8 * L);
    b.pos = 0;
    for (U x = i; x < index.size(); x += N) {
      assert(b.get(1) == !!index[x]);
      if (index[x]) {
        verify(b, rows[index[x] - 1]);
        verified++;
      }
    }
    assert(b.pos == end && fwrite(b.data, 1, L, f) == L);
  }
  assert(!fclose(f) && verified == rows.size());
  printf("%u OK\n", verified);
}
