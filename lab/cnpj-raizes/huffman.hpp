#include <cassert>
// Códigos canônicos em ordem de comprimento e depois de símbolo.
struct Bits {
  vector<Byte> bytes;
  L acc = 0;
  int used = 0;
  void put(U value, int width) {
    assert(width <= 32 && value < (1ULL << width));
    acc = (acc << width) | value;
    used += width;
    while (used >= 8) {
      used -= 8;
      bytes.push_back(Byte(acc >> used));
    }
  }
  void align() {
    if (used)
      put(0, 8 - used);
  }
};
struct Canon {
  vector<U> code;
  vector<Byte> lengths;
  template <class H> Canon(const H &h) : Canon(h.counts, h.depth) {}
  template <class F, class D>
  Canon(const F &counts, const D &depth)
      : code(counts.size()), lengths(code.size()) {
    array<U, 33> next{};
    for (U i = 0; i < code.size(); i++) {
      int d = depth[i];
      if (counts[i] && !d)
        d = 1;
      if (d > 32)
        throw runtime_error("Código acima de 32 bits");
      lengths[i] = d;
      if (d)
        next[d]++;
    }
    L first = 0;
    for (int i = 1; i <= 32; i++) {
      U count = next[i];
      next[i] = U(first);
      first = (first + count) * 2;
    }
    for (U i = 0; i < code.size(); i++)
      if (lengths[i])
        code[i] = next[lengths[i]]++;
  }
  void write(Bits &out, U id) const {
    assert(lengths.at(id));
    out.put(code[id], lengths[id]);
  }
};
