#include "bits.hpp"
#include "direct.hpp"
#include "status.hpp"
struct Bits : Block {
  bool activeOnly = false;
  void write(const Row &r) {
    putDate(r.date);
    put(r.flags, 15);
    put(r.cnae, 24);
    if (!activeOnly)
      put(!!r.status, 1);
    if (r.status) {
      put(numericStatus(r.status), 10);
      putDate(situationDate(r.changed));
    }
    put(r.cep, 27);
    for (int k = 0; k < 2; k++) {
      auto v = r.phone(k);
      put(!!v, 1);
      if (v) {
        put(v >> 32, 2);
        put(U(v), 32);
      }
    }
  }
  void verify(const Row &r) {
    assert(getDate() == r.date && get(15) == r.flags && get(24) == r.cnae);
    auto inactive = activeOnly ? 0 : get(1);
    assert(inactive == !!r.status);
    if (inactive) {
      assert(get(10) == numericStatus(r.status));
      assert(getDate() == situationDate(r.changed));
    }
    assert(get(27) == r.cep);
    for (int k = 0; k < 2; k++) {
      uint64_t v = 0;
      if (get(1)) {
        v = uint64_t(get(2)) << 32;
        v += get(32);
      }
      assert(v == r.phone(k));
    }
  }
  void putOrder(U o) {
    U v = shortOrder(o);
    put(v, 5);
    if (v == 31)
      put(o, 21);
  }
  U getOrder() {
    U v = get(5);
    if (v == 31)
      return get(21);
    v += 2;
    return v / 10 * 36 + v % 10;
  }
};
int main(int argc, char **argv) {
  bool active = argc == 4 && string_view(argv[3]) == "--active";
  assert(active || argc == 3);
  const U N = stoul(argv[1]), M = stoul(argv[2]);
  assert(N && M && (active || N % 3 == 0));
  vector<U> index(100000000);
  vector<Row> rows;
  rows.reserve(active ? 27601301 : 71476473);
  vector<vector<Row>> other(M);
  vector<U> sizes(N + M, 8);
  for (U i = 0; i < N; i++)
    sizes[i] = 1 + (99999999 - i) / N;
  each([&](Row r) {
    if (active && r.status)
      return;
    U bits = directBits(r) - active;
    if (r.o == 1)
      sizes[r.root % N] += bits;
    else
      sizes[N + bucket(r.root, r.o, M)] +=
          bits + orderBits(r.o) + width(99999999 / M);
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
  vector<FILE *> files;
  if (active)
    files = {fopen("tmp/range-cep/ativas-0001.bin", "wb"),
             fopen("tmp/range-cep/ativas-demais.bin", "wb")};
  else
    files = {fopen("tmp/range-cep/direct-0.bin", "wb"),
             fopen("tmp/range-cep/direct-1.bin", "wb"),
             fopen("tmp/range-cep/direct-2.bin", "wb")};
  U count = 0;
  for (U i = 0; i < N + M; i++) {
    Bits b;
    b.activeOnly = active;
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
            b.putOrder(r.o);
            b.write(r);
          } else {
            U q = b.get(width(99999999 / M)), o = b.getOrder();
            U root = q * M + (i - N + M - 7919ULL * (o - 1) % M) % M;
            assert(root == r.root && o == r.o && seen.emplace(root, o).second);
            b.verify(r);
            count++;
          }
        }
      }
      assert(b.pos == sizes[i] && b.pos <= len * 8);
      if (!pass) {
        auto out = files[active ? (i >= N) : i % 3];
        assert(out && fwrite(b.data, len, 1, out) == 1);
      }
    }
  }
  for (auto out : files)
    assert(!fclose(out));
  assert(count == (active ? 28951681 : 74791846));
  printf("0001 %zu demais %zu\n", rows.size(), count - rows.size());
  printf("%u OK\n", count);
}
