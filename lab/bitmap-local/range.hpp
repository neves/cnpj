#pragma once
#include <cstdint>
#include <vector>
struct Count {
  int n[2] = {1, 1};

  void add(int bit, int limit) {
    if (++n[bit] >= limit) {
      n[0] = (n[0] + 1) / 2;
      n[1] = (n[1] + 1) / 2;
    }
  }
};
template <bool encode>
void code(uint8_t *raw, int len, std::vector<uint8_t> &packed, size_t index,
          const uint8_t *exists = nullptr) {
  uint32_t low = 0, high = UINT32_MAX, x = 0;
  auto get = [&]() { return packed.at(index++); };
  if (!encode)
    for (int i = 0; i < 4; i++)
      x = x * 256 + get();
  Count ctx[64];

  uint64_t prev = 0, older = 0;
  for (int j = 0; j < len; j++) {
    int byte = encode ? raw[j] : 0;
    for (int i = 0; i < 8; i++) {
      if (exists && !(exists[j] & (1 << i))) {
        older = older * 2 + (prev >> 63);
        prev *= 2;
        continue;
      }
      // Prior bits at distances 8, 99, 91, 107 and 16 plus the immediate
      // predecessor.
      int pattern = ((prev >> 7) & 1) | (((older >> 34) & 1) << 1) |
                    (((older >> 26) & 1) << 2) | (((older >> 42) & 1) << 3) |
                    (((prev >> 15) & 1) << 4);
      auto &c = ctx[pattern * 2 + (prev & 1)];
      int p = ((2 * c.n[1] - 1) * 32768) / (c.n[0] + c.n[1] - 1);
      uint32_t mid = low + ((uint64_t(high - low) * p) >> 16);
      int bit = encode ? (byte >> i) & 1 : x <= mid;
      if (!encode)
        byte |= bit << i;
      if (bit)
        high = mid;
      else
        low = mid + 1;
      while ((low ^ high) < (1u << 24)) {
        if (encode)
          packed.push_back(low >> 24);
        else
          x = x * 256 + get();
        low <<= 8;
        high = (high << 8) | 255;
      }
      c.add(bit, 1024);
      older = older * 2 + (prev >> 63);
      prev = prev * 2 + bit;
    }
    if (!encode)
      raw[j] = byte;
  }
  if (encode)
    for (int i = 0; i < 4; i++) {
      packed.push_back(low >> 24);
      low <<= 8;
    }
}
