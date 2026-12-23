#include "range.hpp"
#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <vector>
using namespace std;
using Bytes = vector<uint8_t>;
int bit(const Bytes &b, size_t i) { return (b.at(i / 8) >> (i % 8)) & 1; }
void writeFile(const char *path, const Bytes &b) {
  ofstream f(path, ios::binary);
  if (!f.write((const char *)b.data(), b.size()))
    throw runtime_error("write");
}
int main(int argc, char **argv) {
  ifstream f("junto", ios::binary);
  Bytes base(12500000), active(base.size()), mask, ternary;
  for (auto b : {&base, &active})
    if (!f.read((char *)b->data(), b->size()))
      return 1;
  if (argc == 2) {
    Bytes packed, restored(active.size());
    bool conditional = string(argv[1]) == "conditional";
    const uint8_t *exists = conditional ? base.data() : nullptr;
    code<true>(active.data(), active.size(), packed, 0, exists);
    code<false>(restored.data(), restored.size(), packed, 0, exists);
    assert(restored == active);
    writeFile(conditional ? "conditional.range" : "control.range", packed);
    cout << argv[1] << " " << packed.size() << endl;
    return 0;
  }
  size_t count = 0;
  for (size_t i = 0; i < 8 * base.size(); i++) {
    int exists = bit(base, i), on = bit(active, i);
    assert(on <= exists);
    if (exists) {
      if (count % 8 == 0)
        mask.push_back(0);
      mask.back() |= on << (count++ % 8);
    }
    if (i % 5 == 0)
      ternary.push_back(0);
    ternary.back() = ternary.back() * 3 + exists + on;
  }
  writeFile("mask", mask);
  writeFile("ternary", ternary);
  size_t j = 0;
  for (size_t i = 0; i < 8 * base.size(); i++) {
    assert((bit(base, i) ? bit(mask, j++) : 0) == bit(active, i));
    int value = ternary[i / 5];
    for (int k = i % 5; k < 4; k++)
      value /= 3;
    assert((value % 3 != 0) == bit(base, i) &&
           (value % 3 == 2) == bit(active, i));
  }
  assert(j == count);
  cout << count << " valid entries" << endl;
}
