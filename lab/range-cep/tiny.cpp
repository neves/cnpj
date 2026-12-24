#include "bits.hpp"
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
  auto top = [&](vector<U> &freq, U count, U bits) {
    vector<U> keys;
    for (U i = 0; i < freq.size(); i++)
      if (freq[i])
        keys.push_back(i);
    sort(keys.begin(), keys.end(), [&](U a, U b) {
      return freq[a] != freq[b] ? freq[a] > freq[b] : a < b;
    });
    assert(keys.size() >= count);
    U hits = 0;
    for (U i = 0; i < count; i++) {
      dict.put(keys[i], bits);
      hits += freq[keys[i]];
    }
    printf("%u entries %u hits top %u freq %u\n", count, hits, keys[0],
           freq[keys[0]]);
    fill(freq.begin(), freq.end(), count);
    for (U i = 0; i < count; i++)
      freq[keys[i]] = i;
  };
  top(fc, 32, 15);
  top(cc, 320, 24);
  auto f = fopen("tmp/range-cep/tiny.dict", "wb");
  assert(f && fwrite(dict.data, 1, 1020, f) == 1020 && !fclose(f));
  vector<U> flags(32), cnaes(320);
  dict.pos = 0;
  for (auto &v : flags)
    v = dict.get(15);
  for (auto &v : cnaes)
    v = dict.get(24);
  vector<unsigned char> lengths(index.size());
  auto encode = [&](Block &b, const Record &r) {
    b.putDate(r.date);
    U i = fc[r.flags];
    if (i < 2)
      b.put(i, 2);
    else if (i < 6)
      b.put(8 + i - 2, 4);
    else if (i < 32)
      b.put(96 + i - 6, 7);
    else {
      b.put(31, 5);
      b.put(r.flags, 15);
    }
    U j = cc[r.cnae];
    if (j < 64)
      b.put(j, 7);
    else if (j < 320)
      b.put(512 + j - 64, 10);
    else {
      b.put(3, 2);
      b.put(r.cnae, 24);
    }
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
    U i = b.get(2), v;
    if (i < 2)
      v = flags[i];
    else if (i == 2)
      v = flags[2 + b.get(2)];
    else {
      U t = b.get(3);
      v = t == 7 ? b.get(15) : flags.at(6 + t * 4 + b.get(2));
    }
    assert(v == r.flags);
    if (!b.get(1))
      v = cnaes[b.get(6)];
    else if (!b.get(1))
      v = cnaes[64 + b.get(8)];
    else
      v = b.get(24);
    assert(v == r.cnae && b.get(27) == r.cep);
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
  f = fopen("tmp/range-cep/tiny.bin", "wb");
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
