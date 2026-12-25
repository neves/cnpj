#include "bits.hpp"
struct Bits : Block {
  void write(const Row &r) {
    putDate(r.date);
    for (int i = 0; i < 6; i++) {
      auto v = r.symbol(i);
      put(h[i].code[v], h[i].bits[v]);
      if (i == 2 && v)
        putDate(situationDate(r.changed));
      if (i == 3 && v)
        put(r.cep % 10000, 14);
      if (i >= 4 && v)
        put(r.phone(i - 4) % 1000000, 20);
    }
  }
  void verify(const Row &r) {
    assert(getDate() == r.date);
    for (int i = 0; i < 6; i++) {
      auto &t = h[i].tree;
      auto a = t.back();
      while (a.l || a.r)
        a = t[get(1) ? a.r : a.l];
      assert(a.v == r.symbol(i));
      if (i == 2 && a.v)
        assert(getDate() == situationDate(r.changed));
      if (i == 3 && a.v)
        assert((a.v - 1) * 10000 + get(14) == r.cep);
      if (i >= 4 && a.v)
        assert(a.v * 1000000ULL + get(20) == r.phone(i - 4));
    }
  }
};
int main() {
  for (U day = 0; day <= 65535; day++) {
    Bits b;
    b.putDate(day);
    assert(b.pos == dateBits(day));
    b.pos = 0;
    assert(b.getDate() == day);
  }
  FILE *f = fopen("tmp/range-cep/dict", "rb");
  assert(f);
  for (auto &t : h) {
    U n;
    assert(fread(&n, 4, 1, f) == 1);
    t.tree.resize(n);
    assert(fread(t.tree.data(), 12, n, f) == n);
    U sz = 1;
    for (auto node : t.tree)
      sz = max(sz, node.v + 1);
    t.bits.resize(sz);
    t.code.resize(sz);
    t.visit(n - 1, 0, 0);
  }
  fclose(f);
  constexpr U N = 900000, M = 93000;
  vector<U> index(100000000);
  vector<Row> rows;
  rows.reserve(71476473);
  vector<vector<Row>> other(M);
  vector<U> sizes(N + M, 8);
  for (U i = 0; i < N; i++)
    sizes[i] = 1 + (99999999 - i) / N;
  each([&](Row r) {
    U bits =
        rowDateBits(r) + 14 * !!r.cep + 20 * !!r.phone(0) + 20 * !!r.phone(1);
    for (int k = 0; k < 6; k++)
      bits += h[k].bits[r.symbol(k)];
    if (r.o == 1)
      sizes[r.root % N] += bits;
    else
      sizes[N + bucket(r.root, r.o, M)] += bits + 21 + width(99999999 / M);
    if (r.o == 1) {
      assert(!index[r.root]);
      rows.push_back(r);
      index[r.root] = rows.size();
    } else
      other[bucket(r.root, r.o, M)].push_back(r);
  });
  U mainBytes = (*max_element(sizes.begin(), sizes.begin() + N) + 7) / 8;
  U branchBytes = (*max_element(sizes.begin() + N, sizes.end()) + 7) / 8;
  printf("%u %u bytes, %u total\n", mainBytes, branchBytes,
         mainBytes * N + branchBytes * M);
  fflush(stdout);
  assert(mainBytes <= 1024 && branchBytes <= 1024);
  FILE *files[] = {fopen("tmp/range-cep/date-0.bin", "wb"),
                   fopen("tmp/range-cep/date-1.bin", "wb")};
  U count = 0;
  for (U i = 0; i < N + M; i++) {
    Bits b;
    U len = i < N ? mainBytes : branchBytes;
    for (int pass = 0; pass < 2; pass++) {
      b.pos = 0;
      if (i < N) {
        for (U x = i; x < index.size(); x += N) {
          auto id = index[x];
          if (!pass)
            b.put(!!id, 1);
          else
            assert(b.get(1) == !!id);
          if (id) {
            auto &r = rows[id - 1];
            assert(r.root == x);
            if (!pass)
              b.write(r);
            else {
              b.verify(r);
              count++;
            }
          }
        }
      } else {
        auto &v = other[i - N];
        if (!pass)
          b.put(v.size(), 8);
        else
          assert(b.get(8) == v.size());
        set<pair<U, U>> seen;
        for (auto &r : v) {
          if (!pass) {
            b.put(r.root / M, width(99999999 / M));
            b.put(r.o, 21);
            b.write(r);
          } else {
            U q = b.get(width(99999999 / M)), o = b.get(21);
            U root = q * M + (i - N + M - 7919ULL * (o - 1) % M) % M;
            assert(root == r.root && o == r.o && seen.emplace(root, o).second);
            b.verify(r);
            count++;
          }
        }
      }
      assert(b.pos == sizes[i] && b.pos <= len * 8);
      if (!pass) {
        auto out = files[i % 2];
        assert(out && fwrite(b.data, len, 1, out) == 1);
      }
    }
  }
  for (auto out : files)
    assert(!fclose(out));
  assert(count == 74791845);
  printf("%u OK\n", count);
}
