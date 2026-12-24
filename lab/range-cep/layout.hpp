#pragma once
#include "prefix-codec.hpp"
namespace layout {
const string dir = "tmp/range-cep/";
using Byte = unsigned char;
vector<Byte> file(string name) {
  ifstream f(dir + name, ios::binary | ios::ate);
  assert(f);
  vector<Byte> a(f.tellg());
  f.seekg(0);
  assert(f.read((char *)a.data(), a.size()));
  return a;
}
struct Branch {
  U root, order, id, pos;
};
U decimal(U order) {
  U x = 0;
  for (U p = 1, o = order; o; p *= 10, o /= 36) {
    if (o % 36 > 9)
      return 10000 + order;
    x += p * (o % 36);
  }
  return x;
}
struct Source {
  vector<Byte> records = file("records.tmp");
  vector<U> roots = vector<U>(100000000);
  vector<Branch> branches;
  vector<U> old, lens, code;
  Dict reason;
  Source() {
    auto bytes = file("reasons.dict");
    memcpy(reason.data, bytes.data(), bytes.size());
    U n = reason.get(10);
    Huff h;
    h.freq.resize(n);
    h.freq[0] = 1;
    for (U j = 0; j < n; j++) {
      old.push_back(reason.get(5));
      reason.get(10);
      if (reason.get(1))
        reason.get(16);
    }
    U pos = 0;
    auto word = [&]() {
      U v;
      memcpy(&v, records.data() + pos, 4);
      pos += 4;
      return v;
    };
    branches.reserve(3315373);
    for (U i = 0; i < 74791846; i++) {
      U r = word();
      if (i < 71476473) {
        assert(!roots[r]);
        roots[r] = pos;
      } else {
        U order = word();
        assert(roots[r]);
        branches.push_back({r, order, decimal(order) - 2, pos});
      }
      h.freq.at(records.at(pos))++;
      pos += 2 + (records.at(pos + 1) + 7) / 8;
    }
    assert(pos == records.size());
    auto tmp = tmpfile();
    assert(tmp);
    h.build(tmp);
    fclose(tmp);
    lens = h.bits;
    code.resize(n);
    vector<pair<U, U>> sorted;
    for (U i = 0; i < n; i++) {
      assert(lens[i] && lens[i] < 32);
      sorted.emplace_back(lens[i], i);
    }
    sort(sorted.begin(), sorted.end());
    U c = 0, last = 0;
    for (auto [l, i] : sorted) {
      c <<= l - last;
      code[i] = c++;
      last = l;
    }
    sort(branches.begin(), branches.end(),
         [](auto a, auto b) { return tie(a.root, a.id) < tie(b.root, b.id); });
  }
  U cost(U pos, bool original = false) const {
    if (!pos)
      return original ? old[0] : 0;
    return (original ? old : lens)[records[pos]] + records[pos + 1];
  }
};
struct Window {
  U skip = 0, peak = 0;
  bool add(U bits) {
    U end = skip + (bits + 7) / 8;
    peak = max(peak, end);
    skip = end > 510 ? end - 510 : 0;
    return end <= 1020;
  }
};
} // namespace layout
