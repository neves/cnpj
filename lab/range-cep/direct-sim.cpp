#include "direct.hpp"
struct BranchCost {
  U root, o, bits;
};
int main(int argc, char **argv) {
  bool active = argc == 2 && string_view(argv[1]) == "--active";
  assert(active || argc == 1);
  vector<unsigned char> roots(100000000);
  vector<BranchCost> other;
  uint64_t bits = 0;
  each([&](Row r) {
    if (active && r.status)
      return;
    U size = directBits(r) - active;
    assert(size < 256);
    if (r.o == 1) {
      assert(!roots[r.root]);
      roots[r.root] = size;
    } else
      other.push_back({r.root, r.o, size + orderBits(r.o)});
    bits += size;
  });
  printf("payload %llu\n", (unsigned long long)bits);
  for (int type = 0; type < 2; type++) {
    U best = UINT_MAX;
    U start = active ? (type ? 30000 : 400000) : (type ? 95000 : 1100000);
    U end = active ? (type ? 85000 : 950000) : (type ? 180000 : 1800000);
    for (U n = start; n <= end;
         n += active ? (type ? 250 : 2500) : (type ? 1000 : 10000)) {
      vector<U> sums(n, type ? 8 : 0);
      if (type) {
        U q = width(99999999 / n);
        for (auto b : other)
          sums[bucket(b.root, b.o, n)] += q + b.bits;
      } else {
        for (U i = 0; i < roots.size(); i += n) {
          U len = min<U>(n, roots.size() - i);
          for (U j = 0; j < len; j++)
            sums[j] += 1 + roots[i + j];
        }
      }
      U bytes = (*max_element(sums.begin(), sums.end()) + 7) / 8;
      if (bytes <= 1024 && n * bytes < best) {
        best = n * bytes;
        printf("%d %u %u %u\n", type, n, bytes, best);
        fflush(stdout);
      }
    }
  }
}
