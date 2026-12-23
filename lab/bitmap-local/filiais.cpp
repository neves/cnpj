#include <algorithm>
#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <vector>
using namespace std;
using Bytes = vector<uint8_t>;
void put(Bytes &v, uint64_t x) {
  while (x >= 128) {
    v.push_back((x & 127) | 128);
    x >>= 7;
  }
  v.push_back(x);
}
uint64_t get(const Bytes &v, size_t &i) {
  uint64_t x = 0;
  for (int s = 0; s < 64; s += 7) {
    int b = v.at(i++);
    x |= uint64_t(b & 127) << s;
    if (b < 128)
      return x;
  }
  throw runtime_error("Invalid integer");
}
// Model short integers and binary tails separately. Contexts distinguish runs
// on the same root and branches starting at order 0002.
struct Model {
  uint32_t n[2] = {1, 1};
};
template <bool writing> Bytes transform(const Bytes &in) {
  Bytes out;
  size_t cursor = 0;
  uint32_t lo = 0, hi = UINT32_MAX, x = 0;
  if (!writing)
    for (int i = 0; i < 4; i++)
      x = x * 256 + in.at(cursor++);
  vector<Model> models(10 * 4096);
  auto bit = [&](int ctx, unsigned b) {
    auto &m = models.at(ctx);
    uint32_t mid = lo + uint64_t(hi - lo) * m.n[1] / (m.n[0] + m.n[1]);
    if (!writing)
      b = x <= mid;
    if (b)
      hi = mid;
    else
      lo = mid + 1;
    m.n[b] += 2;
    if (m.n[b] > 8192)
      for (auto &v : m.n)
        v = v / 2 + 1;
    while ((hi ^ lo) < (1u << 24)) {
      if (writing)
        out.push_back(lo >> 24);
      else
        x = x * 256 + in.at(cursor++);
      hi = hi * 256 + 255;
      lo *= 256;
    }
    return b;
  };
  auto number = [&](int ctx, unsigned v) {
    int base = ctx * 4096, n = 0;
    ++v;
    while (bit(base + n, (v >> (n + 1)) != 0))
      ++n;
    unsigned y = 1;
    for (int j = n - 1; j >= 0; j--)
      y = y * 2 + bit(base + 64 + n * 128 + min(y, 127u), (v >> j) & 1);
    return y - 1;
  };
  Bytes a, b, c;
  size_t r = 0, s = 0, t = 0, count = 0;
  if (writing) {
    auto l = get(in, r), m = get(in, r);
    s = r + l;
    t = s + m;
    for (size_t i = t; i < in.size(); i++)
      count += in[i] < 128;
  }
  count = number(0, count);
  bool lastSame = false;
  for (size_t i = 0; i < count; i++) {
    auto gap = number(1 + lastSame, writing ? get(in, r) : 0);
    auto start = number(3 + (gap == 0), writing ? get(in, s) : 0);
    auto length =
        number(5 + (gap == 0) * 2 + (start == 0), writing ? get(in, t) : 0);
    lastSame = gap == 0;
    if (!writing) {
      put(a, gap);
      put(b, start);
      put(c, length);
    }
  }
  if (writing) {
    for (int i = 0; i < 4; i++) {
      out.push_back(lo >> 24);
      lo <<= 8;
    }
  } else {
    put(out, a.size());
    put(out, b.size());
    for (auto v : {&a, &b, &c})
      out.insert(out.end(), v->begin(), v->end());
  }
  return out;
}
int main(int argc, char **argv) {
  for (int k = 1; k < argc; k++) {
    string path = argv[k];
    ifstream f(path, ios::binary);
    assert(f);
    vector<uint32_t> dir(100001);
    f.read((char *)dir.data(), 400004);
    assert(dir.front() == 400004);
    Bytes delta, roots, starts, lengths;
    uint64_t last = 0, prevRoot = 0, end = 0, start = 0;
    auto flush = [&]() {
      if (!start)
        return;
      put(roots, start / 10000 - prevRoot);
      put(starts, start % 10000 - 2);
      put(lengths, end - start);
      prevRoot = start / 10000;
    };
    for (int p = 0; p < 100000; p++) {
      for (uint32_t i = dir[p]; i < dir[p + 1]; i += 3) {
        uint32_t x = 0;
        f.read((char *)&x, 3);
        assert(f && x < 10000000 && x % 10000 >= 2);
        uint64_t key = uint64_t(p) * 10000000 + x;
        assert(key > last);
        put(delta, key - last - 1);
        last = key;
        if (key != end + 1) {
          flush();
          start = key;
        }
        end = key;
      }
    }
    flush();
    assert(f.peek() == EOF);
    Bytes runs;
    put(runs, roots.size());
    put(runs, starts.size());
    for (auto v : {&roots, &starts, &lengths})
      runs.insert(runs.end(), v->begin(), v->end());
    ofstream(path + ".delta", ios::binary)
        .write((char *)delta.data(), delta.size());
    ofstream(path + ".runs", ios::binary)
        .write((char *)runs.data(), runs.size());
    auto compressed = transform<true>(runs);
    assert(transform<false>(compressed) == runs);
    ofstream(path + ".packed", ios::binary)
        .write((char *)compressed.data(), compressed.size());
    // Reconstruct both original files including every directory offset.
    for (bool grouped : {true, false}) {
      size_t a = 0, b = 0, c = 0, d = 0;
      if (grouped) {
        auto nr = get(runs, a), ns = get(runs, a);
        b = a + nr;
        c = b + ns;
      }
      uint64_t root = 0, key = 0;
      int prefix = 0;
      Bytes rebuilt(400004);
      auto fill = [&](int p) {
        while (prefix <= p) {
          uint32_t n = rebuilt.size();
          for (int j = 0; j < 4; j++)
            rebuilt[4 * prefix + j] = n >> (8 * j);
          prefix++;
        }
      };
      while (grouped ? c < runs.size() : d < delta.size()) {
        uint64_t count = 1;
        if (grouped) {
          root += get(runs, a);
          key = root * 10000 + get(runs, b) + 2;
          count += get(runs, c);
        } else
          key += get(delta, d) + 1;
        fill(key / 10000000);
        for (uint64_t j = 0; j < count; j++) {
          uint32_t x = (key + j) % 10000000;
          for (int h = 0; h < 3; h++)
            rebuilt.push_back(x >> (8 * h));
        }
      }
      fill(100000);
      ifstream src(path, ios::binary);
      Bytes ref(rebuilt.size());
      assert(src.read((char *)ref.data(), ref.size()) && src.peek() == EOF &&
             ref == rebuilt);
    }
    cout << path << " validated " << delta.size() << " " << runs.size() << endl;
  }
}
