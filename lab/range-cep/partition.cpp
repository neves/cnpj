// December 2026: compare independent blocks and pairs of overlapping pages.
#include <algorithm>
#include <bit>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <numeric>
#include <string>
#include <vector>
using namespace std;
using U = uint32_t;
template <class T> vector<T> load(const char *name, U count) {
  vector<T> a(count);
  auto f = fopen(name, "rb");
  assert(f && fread(a.data(), sizeof(T), count, f) == count && getc(f) == EOF);
  fclose(f);
  return a;
}
struct Result {
  U bytes = UINT32_MAX, n = 0, stride = 0, peak = 0, skip = 0;
  void show(const char *name) const {
    printf("%s: %u bytes, %u groups, stride %u, peak %u, max skip %u\n", name,
           bytes, n, stride, peak, skip);
  }
};
void search(const vector<uint8_t> &lengths, const vector<double> &keys) {
  bool branches = !keys.empty();
  printf("input bits %llu\n",
         (unsigned long long)accumulate(lengths.begin(), lengths.end(), 0ULL));
  Result fixed, sliding, half;
  vector<U> chosen;
  for (U n = branches ? 30000 : 330000; n <= (branches ? 100000 : 900000);
       n += branches ? 250 : 2000) {
    vector<U> sizes(n, branches ? 8 : 0);
    if (branches) {
      vector<U> counts(n);
      U saved = 12 - (bit_width(99999999 / n));
      for (U i = 0; i < keys.size(); i++) {
        U b = uint64_t(keys[i]) % n;
        sizes[b] += lengths[i] - saved;
        counts[b]++;
      }
      if (*max_element(counts.begin(), counts.end()) > 255)
        continue;
    } else {
      for (U j = 0; j < lengths.size(); j += n) {
        U end = min(n, U(lengths.size()) - j);
        for (U i = 0; i < end; i++)
          sizes[i] += lengths[j + i];
      }
    }
    for (auto &s : sizes)
      s = (s + 7) / 8;
    U peak = *max_element(sizes.begin(), sizes.end());
    if (peak <= 1024 && n * peak < fixed.bytes)
      fixed = {n * peak, n, peak, 0, 0};
    // Page i has a two-byte little-endian offset then stride-2 payload bytes.
    // A group must fit in the payload of pages i and i+1.
    auto trial = [&](U stride, Result &best) {
      U cap = stride - 2, carry = 0, high = 0, skip = 0;
      for (U s : sizes) {
        skip = max(skip, carry);
        high = max(high, carry + s);
        if (high > 1020)
          return false;
        carry = carry + s > cap ? carry + s - cap : 0;
      }
      U bytes = (n + 1) * stride;
      if (bytes < best.bytes)
        best = {bytes, n, stride, high, skip};
      return true;
    };
    if (peak > 1020)
      continue;
    if (trial(512, half) && half.n == n)
      chosen = sizes;
    U lo = 512, hi = max(512u, peak + 2);
    while (lo < hi) {
      U mid = (lo + hi) / 2;
      // For larger strides only the first 1024 bytes can be read.
      U cap = mid - 2, carry = 0;
      bool ok = true;
      for (U s : sizes) {
        if (carry + s > 1020) {
          ok = false;
          break;
        }
        carry = carry + s > cap ? carry + s - cap : 0;
      }
      if (ok)
        hi = mid;
      else
        lo = mid + 1;
    }
    assert(trial(lo, sliding));
  }
  fixed.show("fixed");
  half.show("512");
  sliding.show("variable");
  assert(!chosen.empty());
  const char *path =
      branches ? "tmp/range-cep/pages-branches" : "tmp/range-cep/pages-roots";
  auto file = fopen(path, "wb");
  assert(file &&
         fwrite(chosen.data(), sizeof(U), chosen.size(), file) ==
             chosen.size() &&
         !fclose(file));
}
int main(int argc, char **argv) {
  const string limit = argc == 2 ? argv[1] : "64";
  assert(limit == "256" || limit == "64");
  const string base = "tmp/range-cep/partition-";
  search(load<uint8_t>((base + "roots" + limit).c_str(), 100000000), {});
  search(load<uint8_t>((base + "lengths" + limit).c_str(), 3315372),
         load<double>("tmp/range-cep/partition-keys", 3315372));
}
