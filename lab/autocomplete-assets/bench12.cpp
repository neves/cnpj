#include <bits/stdc++.h>
#include <cassert>
#include <libdeflate.h>
using namespace std;
// See bench12.md for the build command and layout.
#ifdef NDEBUG
#error "This benchmark requires assertions"
#endif
int main(int argc, char **argv) {
  assert(argc == 2);
  vector<int> before(19900), after(19900);
  atomic<int> completed = 0;
  long long total = 0, changed = 0, count = 0, padded = 0, zero = 0, old = 0,
            smaller = 0, bigger = 0;
#pragma omp parallel num_threads(4)                                            \
    reduction(+ : total, changed, count, padded, zero, old, smaller, bigger)
  {
    auto dec = libdeflate_alloc_decompressor();
    auto enc = libdeflate_alloc_compressor(12);
    vector<char> buf(1000000), out(1000000);
#pragma omp for schedule(dynamic)
    for (int i = 0; i < 19900; i++) {
      char path[32];
      sprintf(path, "/%03d/%02d.bin", i / 100, i % 100);
      ifstream f(string(argv[1]) + path, ios::binary);
      f.read(out.data(), out.size());
      size_t len, raw = f.gcount();
      assert(raw && !libdeflate_gzip_decompress(dec, out.data(), raw,
                                                buf.data(), buf.size(), &len));
      old += raw;
      auto u = [&](int k) { return (unsigned char)buf[k]; };
      int n = u(4) + 256 * u(5), m = u(6) + 256 * u(7), s = 637 + 5 * (n - m),
          a = s + 14 * n;
      count += n;
      for (int j = s + 9 * n; j < s + 11 * n; j++)
        a += max(0, u(j) - 1);
      string data(buf.data(), a);
      bool dirty = false;
      for (int j = s + 11 * n; j < s + 12 * n; j++) {
        if (!u(j))
          continue;
        string_view v(buf.data() + a, u(j) - 1);
        a += v.size();
        if (v == "00000000" || v == "       0" || v.empty()) {
          zero++;
          dirty = true;
          data[j] = 0;
          continue;
        }
        if (v.size() == 7) {
          padded++;
          dirty = true;
          data[j] = 9;
          data += '0';
        } else
          assert(v.size() == 8);
        data += v;
      }
      changed += dirty;
      data.append(buf.data() + a, len - a);
      assert(data.substr(0, 2) == "C3");
      string packed = data.substr(0, s + 2 * n);
      packed[1] = '5';
      packed.resize(s + 4 * n);
      constexpr int sizes[] = {0, 1, 3, 5}, states[] = {0, 1, 4, 5, 10};
      for (int j = 0; j < n; j++) {
        int f = u(s + 2 * n + j), po = u(s + 3 * n + j),
            na = u(s + 4 * n + j) + 256 * u(s + 5 * n + j);
        int size = find(begin(sizes), end(sizes), po) - sizes;
        int state = find(begin(states), end(states), f & 15) - states;
        int prefix = na == 8885 ? 511 : na / 10;
        assert(size < 4 && state < 5 && prefix < 512);
        packed[s + 2 * n + j] = state | (size << 3) | ((f & 16) << 1) |
                                ((prefix >> 8) << 6) | (f & 128);
        packed[s + 3 * n + j] = prefix;
      }
      packed.append(data, s + 6 * n, string::npos);
      assert(packed.size() + 2 * n == data.size());
      for (int j = 0; j < n; j++) {
        unsigned char x = packed[s + 2 * n + j];
        int q = (unsigned char)packed[s + 3 * n + j] + ((x & 64) << 2);
        if (q == 511)
          q = 888;
        int r = (4 * (q / 100) + 3 * (q / 10 % 10) + 2 * (q % 10)) % 11;
        assert(q * 10 + (r < 2 ? 0 : 11 - r) ==
               u(s + 4 * n + j) + 256 * u(s + 5 * n + j));
        assert(sizes[(x >> 3) & 3] == u(s + 3 * n + j));
        assert((states[x & 7] | ((x & 32) >> 1) | (x & 128)) ==
               u(s + 2 * n + j));
      }
      assert(packed.compare(s + 4 * n, string::npos, data, s + 6 * n,
                            string::npos) == 0);
      data.swap(packed);
      auto sz = libdeflate_gzip_compress(enc, data.data(), data.size(),
                                         out.data(), out.size());
      assert(sz);
      total += sz;
      smaller += sz < raw;
      bigger += sz > raw;
      before[i] = raw;
      after[i] = sz;
      int done = ++completed;
      if (done % 500 == 0)
        cerr << done << " processed\n";
    }
    libdeflate_free_compressor(enc);
    libdeflate_free_decompressor(dec);
  }
  for (auto &v : {&before, &after}) {
    sort(v->begin(), v->end());
    cout << "p50 " << (*v)[9949] << " p95 " << (*v)[18904] << " max "
         << v->back() << endl;
  }
  cout << count << " records " << old << " old " << total << " normalized "
       << changed << " changed " << zero << " zero " << padded << " padded "
       << smaller << " smaller " << bigger << " bigger\n";
}
