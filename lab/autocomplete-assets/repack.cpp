#ifdef NDEBUG
#error This experiment requires assertions
#endif
// Recompress exactly the same bytes with the native builder's codec.
// g++ -std=c++17 -O3 repack.cpp -ldeflate -o repack
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <libdeflate.h>
#include <string>
#include <vector>
using namespace std;
int main(int argc, char **argv) {
  if (argc != 3)
    return 1;
  const string dir = string(argv[1]) + "-lib" + argv[2];
  filesystem::create_directories(dir);
  const string source = string(argv[1]) + "-gzip";
  ifstream sizes(source + "/sizes.csv");
  ofstream results(dir + "/sizes.csv");
  string line;
  getline(sizes, line);
  results << line << endl;
  auto enc = libdeflate_alloc_compressor(stoi(argv[2]));
  auto dec = libdeflate_alloc_decompressor();
  assert(enc && dec);
  vector<char> raw(1 << 20), check(raw.size()),
      packed(libdeflate_gzip_compress_bound(enc, raw.size()));
  int completed = 0;
  while (getline(sizes, line)) {
    int file, count, size;
    assert(sscanf(line.c_str(), "%d,%d,%d", &file, &count, &size) == 3);
    const string path = "/" + to_string(file) + ".bin";
    ifstream input(source + path, ios::binary);
    vector<char> src(size);
    input.read(src.data(), size);
    assert(input);
    size_t len = 0, actual = 0;
    assert(!libdeflate_gzip_decompress(dec, src.data(), size, raw.data(),
                                       raw.size(), &len));
    auto n = libdeflate_gzip_compress(enc, raw.data(), len, packed.data(),
                                      packed.size());
    assert(n);
    assert(!libdeflate_gzip_decompress(dec, packed.data(), n, check.data(),
                                       check.size(), &actual));
    assert(actual == len &&
           equal(raw.begin(), raw.begin() + len, check.begin()));
    ofstream out(dir + path, ios::binary);
    out.write(packed.data(), n);
    out.close();
    assert(out);
    results << file << "," << count << "," << n << endl;
    completed++;
  }
  libdeflate_free_compressor(enc);
  libdeflate_free_decompressor(dec);
  assert(completed == 200);
}
