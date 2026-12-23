// Experimental block codec. Input length in bytes, then offsets, then
// range-coded blocks.
#include <algorithm>
#include <array>
#include <cassert>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <random>
#include <vector>
#include <zstd.h>
using namespace std;
using Bytes = vector<uint8_t>;
using Clock = chrono::steady_clock;
double elapsed(Clock::time_point start) {
  return chrono::duration<double, milli>(Clock::now() - start).count();
}
constexpr int block = 65536;

#include "range.hpp"
int main(int argc, char **argv) {
  if (argc == 5 && string(argv[1]) == "query") {
    int bytes = stoi(argv[2]);
    ifstream original(argv[3], ios::binary), encoded(argv[4], ios::binary);
    int size = 0;
    encoded.read((char *)&size, 4);
    assert(size == 12500000);
    Bytes raw(size);
    assert(original.read((char *)raw.data(), size));
    vector<uint32_t> offsets(1 + (size + bytes - 1) / bytes);
    encoded.read((char *)offsets.data(), 4 * offsets.size());
    Bytes packed(offsets.back()), out(bytes);
    assert(encoded.read((char *)packed.data(), packed.size()));
    bool zstd = string(argv[4]).find(".blocks") != string::npos;
    mt19937 random(42);
    vector<double> times;
    for (int i = 0; i < 128; i++) {
      int pos = random() % size;
      auto start = Clock::now();
      int b = pos / bytes, len = min(bytes, size - b * bytes);
      if (zstd) {
        auto n = ZSTD_decompress(out.data(), len, packed.data() + offsets[b],
                                 offsets[b + 1] - offsets[b]);
        assert(n == size_t(len));
      } else
        code<false>(out.data(), len, packed, offsets[b]);
      auto value = out[pos % bytes];
      times.push_back(elapsed(start) * 1000);
      assert(value == raw[pos] &&
             equal(out.begin(), out.begin() + len, raw.begin() + b * bytes));
    }
    sort(times.begin(), times.end());
    cout << argv[4] << " median_us " << times[64] << " p95_us " << times[121]
         << endl;
    return 0;
  }
  for (int k = 1; k < argc; k++) {
    ifstream f(argv[k], ios::binary);
    Bytes raw(12500000);
    assert(f.read((char *)raw.data(), raw.size()));
    for (bool zstd : {true, false}) {
      auto start = Clock::now();
      Bytes packed;
      vector<uint32_t> offsets;
      int size = raw.size();
      for (int j = 0; j < size; j += block) {
        offsets.push_back(packed.size());
        int len = min(block, size - j);
        if (zstd) {
          array<uint8_t, block * 2> buf;
          size_t n =
              ZSTD_compress(buf.data(), buf.size(), raw.data() + j, len, 9);
          assert(!ZSTD_isError(n));
          packed.insert(packed.end(), buf.begin(), buf.begin() + n);
        } else
          code<true>(raw.data() + j, len, packed, 0);
      }
      offsets.push_back(packed.size());
      double build = elapsed(start);
      string path = string(argv[k]) + (zstd ? ".blocks" : ".range");
      ofstream o(path, ios::binary);
      o.write((char *)&size, 4);
      o.write((char *)offsets.data(), 4 * offsets.size());
      o.write((char *)packed.data(), packed.size());
      o.close();
      Bytes out(block);
      start = Clock::now();
      for (int j = 0; j < size; j += block) {
        int len = min(block, size - j);
        auto pos = offsets[j / block];
        if (zstd) {
          assert(ZSTD_decompress(out.data(), len, packed.data() + pos,
                                 offsets[j / block + 1] - pos) == size_t(len));
        } else
          code<false>(out.data(), len, packed, pos);
        assert(equal(out.begin(), out.begin() + len, raw.begin() + j));
      }
      double ms = elapsed(start);
      cout << path << " " << 4 + 4 * offsets.size() + packed.size()
           << " build_ms " << build << " decode_ms " << ms << " block_us "
           << ms * 1000 / (offsets.size() - 1) << endl;
    }
  }
}
