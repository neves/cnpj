#include "format.hpp"
int main() {
  auto f = fopen("tmp/range-cep/dict", "rb");
  assert(f);
  for (auto &t : h) {
    U n;
    assert(fread(&n, 4, 1, f) == 1);
    t.tree.resize(n);
    assert(fread(t.tree.data(), 12, n, f) == n);
    U size = 1;
    for (auto node : t.tree)
      size = max(size, node.v + 1);
    t.bits.resize(size);
    t.code.resize(size);
    t.visit(n - 1, 0, 0);
  }
  fclose(f);
  uint64_t totals[8] = {};
  each([&](Row r) {
    for (int i = 0; i < 6; i++)
      totals[i] += h[i].bits[r.symbol(i)];
    totals[3] += 14 * !!r.cep;
    totals[4] += 20 * !!r.phone(0);
    totals[5] += 20 * !!r.phone(1);
    totals[6] += dateBits(r.date);
    totals[7] += rowDateBits(r) - dateBits(r.date);
  });
  for (auto n : totals)
    printf("%lu %.3f\n", n, n / 8388608.);
}
