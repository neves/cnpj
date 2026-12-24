#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <vector>
using namespace std;
int main(int argc, char **argv) {
  if (argc != 2)
    return 1;
  FILE *f = fopen(argv[1], "rb");
  if (!f)
    return 1;
  uint32_t d[100001];
  if (fread(d, 4, 100001, f) != 100001 || d[0] != sizeof d)
    return 1;
  vector<uint64_t> keys;
  for (int i = 0; i < 100000; i++) {
    for (unsigned j = d[i]; j < d[i + 1]; j += 3) {
      unsigned char b[3];
      if (fread(b, 1, 3, f) != 3)
        return 1;
      keys.push_back(i * 10000000ULL + b[0] + 256 * b[1] + 65536 * b[2]);
    }
  }
  if (fgetc(f) != EOF || keys.size() * 3 + sizeof d != d[100000])
    return 1;
  vector<unsigned> peaks(16384);
#pragma omp parallel for
  for (unsigned seed = 0; seed < peaks.size(); seed++) {
    uint16_t counts[32768] = {};
    for (auto x : keys) {
      uint32_t q = (x >> 15) ^ seed;
      uint32_t h = (q ^ (q >> 16)) * 0x9e3779b1u;
      h = (h ^ (h >> 16)) * 0x85ebca6bu;
      counts[(x ^ h) & 32767]++;
    }
    peaks[seed] = *max_element(counts, counts + 32768);
  }
  puts("semente,maximo");
  for (unsigned i = 0; i < peaks.size(); i++)
    printf("%u,%u\n", i, peaks[i]);
}
