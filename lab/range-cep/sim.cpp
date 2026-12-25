#include "format.hpp"
struct Cost {
  unsigned char b[4];
};
vector<Cost> roots(100000000);
struct Branch {
  U root, o;
  Cost cost;
};
vector<Branch> branches;
int main() {
  U counts[8] = {}, total = 0;
  each([&](Row r) {
    total++;
    for (int i = 0; i < 6; i++)
      h[i].add(r.symbol(i));
    counts[r.extra >> 4]++;
    counts[4] += !!r.cep;
    counts[5] += !!r.phone(0);
    counts[6] += !!r.phone(1);
    counts[7] += r.o > 9999;
  });
  assert(total == 74791845);
  for (auto x : counts)
    printf("%u ", x);
  puts("");
  auto f = fopen("tmp/range-cep/dict", "wb");
  for (auto &t : h)
    t.build(f);
  printf("dict %ld\n", ftell(f));
  fclose(f);
  each([&](Row r) {
    U bits = rowDateBits(r);
    Cost cost{};
    for (int i = 0; i < 6; i++) {
      bits += h[i].bits[r.symbol(i)];
      if (i == 3 && r.cep)
        bits += 14;
      if (i >= 4 && r.phone(i - 4))
        bits += 20;
      assert(bits < 256);
      if (i >= 2)
        cost.b[i - 2] = bits;
    }
    if (r.o == 1) {
      assert(!roots[r.root].b[0]);
      roots[r.root] = cost;
    } else
      branches.push_back({r.root, r.o, cost});
  });
  printf("branches %zu\n", branches.size());
  fflush(stdout);
  for (int type = 0; type < 2; type++) {
    U best[4] = {};
    for (U n = type ? 30000 : 450000; n <= (type ? 115000 : 1500000);
         n += type ? 1000 : 10000) {
      U peak[4] = {};
      if (!type) {
        vector<array<uint16_t, 4>> sums(n);
        U j = 0;
        for (auto &c : roots) {
          auto &s = sums[j];
          for (int k = 0; k < 4; k++)
            s[k] += 1 + c.b[k];
          if (++j == n)
            j = 0;
        }
        for (auto s : sums)
          for (int k = 0; k < 4; k++)
            peak[k] = max<U>(peak[k], s[k]);
      } else {
        vector<array<uint16_t, 4>> sums(n);
        for (auto &b : branches) {
          auto &s = sums[bucket(b.root, b.o, n)];
          for (int k = 0; k < 4; k++)
            s[k] += width(99999999 / n) + 21 + b.cost.b[k];
        }
        for (auto s : sums)
          for (int k = 0; k < 4; k++)
            peak[k] = max<U>(peak[k], 8 + s[k]);
      }
      for (int k = 0; k < 4; k++)
        if (peak[k] <= 8192 &&
            (!best[k] || n * ((peak[k] + 7) / 8) < best[k])) {
          best[k] = n * ((peak[k] + 7) / 8);
          printf("%d %d %u %u %u\n", type, k, n, (peak[k] + 7) / 8, best[k]);
          fflush(stdout);
        }
    }
  }
}
