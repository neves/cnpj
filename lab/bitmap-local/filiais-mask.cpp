// Compare conditional models for the branch mask using trusted local files.
#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <vector>
using namespace std;
using Bytes = vector<uint8_t>;
Bytes load(const char *path) {
  ifstream f(path, ios::binary | ios::ate);
  assert(f);
  Bytes b(f.tellg());
  f.seekg(0);
  assert(f.read((char *)b.data(), b.size()));
  return b;
}
int bit(const Bytes &v, int i) { return (v.at(i / 8) >> (i % 8)) & 1; }
struct Counts {
  unsigned n[2] = {1, 1};
};
template <bool encode>
void process(const vector<uint64_t> &keys, const Bytes &primary, Bytes &mask,
             Bytes &packed) {
  unsigned lo = 0, hi = UINT32_MAX, x = 0;
  size_t cursor = 0;
  if (!encode)
    for (int i = 0; i < 4; i++)
      x = x * 256 + packed.at(cursor++);
  Counts ctx[1024];
  for (unsigned i = 0, end = 0; i < keys.size();) {
    unsigned root = keys[i] / 10000;
    while (end < keys.size() && keys[end] / 10000 == root)
      end++;
    unsigned history = 0, start = i;
    unsigned group = (end - i == 1    ? 0
                      : end - i <= 4  ? 1
                      : end - i <= 16 ? 2
                                      : 3);
    unsigned parent = primary.empty() ? 0 : bit(primary, root);
    for (; i < end; i++) {
      unsigned pos = i == start ? (keys[i] % 10000 == 2 ? 0 : 1)
                                : (keys[i - 1] + 1 == keys[i] ? 2 : 3);
      auto &c = ctx[(((parent * 4 + group) * 4 + pos) * 32) + history];
      unsigned mid = lo + uint64_t(hi - lo) * c.n[1] / (c.n[0] + c.n[1]);
      unsigned on = encode ? bit(mask, i) : x <= mid;
      if (!encode)
        mask[i / 8] |= on << (i % 8);
      if (on)
        hi = mid;
      else
        lo = mid + 1;
      while ((lo ^ hi) < (1u << 24)) {
        if (encode)
          packed.push_back(lo >> 24);
        else
          x = x * 256 + packed.at(cursor++);
        lo <<= 8;
        hi = (hi << 8) | 255;
      }
      history = (history * 2 + on) & 31;
      if (++c.n[on] >= 1024)
        for (auto &v : c.n)
          v = (v + 1) / 2;
    }
  }
  if (encode)
    for (int j = 0; j < 4; j++) {
      packed.push_back(lo >> 24);
      lo <<= 8;
    }
}
int main(int argc, char **argv) {
  using Key = uint64_t;
  auto base = load("filiais.bin"), mask = load("filiais.mask");
  vector<Key> keys;
  for (unsigned prefix = 0; prefix < 100000; prefix++) {
    auto offset = [&](unsigned p) {
      unsigned v = 0;
      for (int i = 3; i >= 0; i--)
        v = v * 256 + base[4 * p + i];
      return v;
    };
    for (auto i = offset(prefix); i < offset(prefix + 1); i += 3)
      keys.push_back(Key(prefix) * 10000000 + base[i] + 256 * base[i + 1] +
                     65536 * base[i + 2]);
  }
  for (int i = 0; i < argc; i++) {
    Bytes primary = i ? load(argv[i]) : Bytes{}, packed, restored(mask.size());
    process<true>(keys, primary, mask, packed);
    process<false>(keys, primary, restored, packed);
    assert(restored == mask);
    cout << (i ? "with primary" : "standalone") << " " << packed.size() << endl;
  }
}
