#include "layout.hpp"
using namespace layout;
int main() {
  Source src;
  vector<Byte> lengths(100000000);
  for (int mode = 0; mode < 4; mode++) {
    uint64_t sum = 0;
    for (U r = 0; r < lengths.size(); r++) {
      U n = src.cost(src.roots[r], mode == 0);
      assert(n < 256);
      lengths[r] = n;
      sum += n;
    }
    for (U N = mode ? 720000 : 776000; N <= 830000; N += 2000) {
      vector<U> sizes(N);
      vector<Byte> mask(N);
      uint64_t overhead = 0;
      for (U j = 0; j < lengths.size(); j += N) {
        U end = min(N, U(lengths.size()) - j), k = j / N;
        for (U i = 0; i < end; i++) {
          U len = lengths[i + j];
          sizes[i] += len;
          if (mode >= 2)
            mask[i] |= U(len != 0) << (k % 8);
        }
        if (mode >= 2 && (k % 8 == 7 || j + N >= lengths.size())) {
          for (U i = 0; i < N; i++) {
            U extra = mode == 2 ? (mask[i] == 255 ? 1 : 9)
                                : (mask[i] == 255 || !mask[i] ? 2 : 9);
            sizes[i] += extra;
            overhead += extra;
            mask[i] = 0;
          }
        }
      }
      if (mode == 1) {
        overhead = lengths.size();
        for (U i = 0; i < N; i++)
          sizes[i] += (99999999 - i) / N + 1;
      }
      Window w;
      if (all_of(sizes.begin(), sizes.end(), [&](U s) { return w.add(s); })) {
        cout << "roots " << mode << " N " << N << " payload bits "
             << sum + overhead << " bytes " << 512 * (N + 1) << " peak "
             << w.peak << endl;
        break;
      }
    }
  }
  U most = 0, largest = 0, consecutive = 0, roots = 0;
  auto &b = src.branches;
  for (U i = 0, j; i < b.size(); i = j) {
    bool run = true;
    U bits = 0;
    for (j = i; j < b.size() && b[j].root == b[i].root; j++) {
      bits += src.cost(b[j].pos);
      run &= b[j].id == j - i;
    }
    largest = max(largest, bits);
    most = max(most, j - i);
    roots++;
    consecutive += run;
  }
  cout << "families " << roots << " consecutive " << consecutive
       << " max count " << most << " max body bits " << largest << endl;
  struct Group {
    uint64_t key;
    U bits;
  };
  for (U k : {1, 2, 4, 8, 16, 32})
    for (U mode = 0; mode < 3; mode++) {
      if ((k == 1 && mode == 2) || (k != 1 && mode == 0))
        continue;
      vector<Group> groups;
      uint64_t payload = 0;
      for (U i = 0, j; i < b.size(); i = j) {
        U chunk = b[i].id / k, mask = 0, bits = 0;
        for (j = i;
             j < b.size() && b[j].root == b[i].root && b[j].id / k == chunk;
             j++) {
          U bit = 1u << (b[j].id % k);
          assert(!(mask & bit));
          mask |= bit;
          bits += src.cost(b[j].pos);
        }
        // Original order uses 5 bits and a 21-bit escape. Chunk 0 uses a single
        // bit.
        U header = mode == 0     ? 5 + 21 * (chunk >= 31)
                   : !chunk      ? 1
                   : chunk <= 31 ? 6
                                 : 27;
        if (k > 1)
          header +=
              mode == 1 ? k : 1 + ((mask & (mask + 1)) ? k : bit_width(k - 1));
        uint64_t part = mode == 0 ? b[i].order - 1 : chunk + 1;
        groups.push_back({b[i].root + 7919ULL * part, bits + header});
        payload += bits + header;
      }
      bool found = false;
      for (U M = 48000; M <= 90000; M += 250) {
        U width = bit_width(99999999 / M);
        if (payload + groups.size() * width > M * 4072ULL)
          continue;
        vector<U> sizes(M, 8), counts(M);
        bool ok = true;
        for (auto g : groups) {
          U i = g.key % M;
          if ((sizes[i] += g.bits + width) > 8160 || ++counts[i] > 255) {
            ok = false;
            break;
          }
        }
        Window w;
        if (ok &&
            all_of(sizes.begin(), sizes.end(), [&](U s) { return w.add(s); })) {
          cout << "chunk " << k << " mode " << mode << " M " << M << " groups "
               << groups.size() << " bits "
               << payload + groups.size() * width + 8 * M << " bytes "
               << (M + 1) * 512 << " peak " << w.peak << endl;
          found = true;
          break;
        }
      }
      if (!found)
        cout << "no fit " << k << " " << mode << endl;
    }
}
