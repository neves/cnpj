#include <bits/stdc++.h>
#include <cassert>
#include <zlib.h>
using namespace std;
int main() {
#pragma omp parallel for schedule(dynamic) num_threads(3)
  for (int g = 0; g < 200; g++) {
    char path[200];
    sprintf(path, "tmp/range-cep/%03d.raw", g);
    auto out = fopen(path, "wb");
    assert(out);
    for (int t = 0; t < 2; t++)
      for (int j = 0; j < 100; j++) {
        int f = g * 100 + j;
        sprintf(path, "data/exports/%sativos-2026-12/assets/%03d/%02d.bin",
                t ? "in" : "", g, j);
        auto z = gzopen(path, "rb");
        assert(z);
        static thread_local unsigned char b[2000000];
        int len = gzread(z, b, sizeof b);
        assert(len > 633 && gzeof(z) && gzclose(z) == Z_OK);
        auto read = [](unsigned char *p, int k) {
          uint64_t x = 0;
          while (k)
            x = x * 256 + p[--k];
          return x;
        };
        assert(b[0] == 'C' && b[1] == '5' + t && read(b + 2, 2) == f);
        int n = read(b + 4, 2), m = read(b + 6, 2), off = 633 + 5 * (n - m);
        auto c = [&](int i, int k) { return unsigned(b[off + n * k + i]); };
        int pos = off + n * (13 + 3 * t);
        for (int i = 0; i < n; i++)
          pos += c(i, 7) + c(i, 8);
        int num = pos, ph2 = len, ph1;
        for (int i = 0; i < n; i++) {
          num += 8 * !!(c(i, 12) & 32);
          ph2 -= 10 * !!(c(i, 12) & 128);
        }
        ph1 = ph2;
        for (int i = 0; i < n; i++)
          ph1 -= 10 * !!(c(i, 12) & 64);
        auto phone = [&](int &p) -> uint64_t {
          uint64_t v = 0;
          for (int k = 0; k < 10; k++) {
            assert(p < len && isdigit(b[p]));
            v = v * 10 + b[p++] - 48;
          }
          return v;
        };
        unsigned date = 0, q = 0;
        for (int i = 0; i < n; i++) {
          unsigned o = 1;
          if (i < m) {
            while (q < 5000 && !(b[8 + q / 8] >> (q % 8) & 1))
              q++;
            assert(q < 5000);
          } else {
            auto k = read(b + 633 + 5 * (i - m), 5);
            q = k >> 21;
            o = k & 2097151;
            assert(o > 1 && o < 1679616);
          }
          unsigned root =
              q * 20000 + (f + 20000 - 7919ULL * (o - 1) % 20000) % 20000;
          date = (date + c(i, 0) + 256 * c(i, 1)) & 65535;
          unsigned cep = 0;
          if (c(i, 12) & 32) {
            assert(pos + 8 <= len);
            for (int k = 0; k < 8; k++) {
              assert(isdigit(b[pos]));
              cep = cep * 10 + b[pos++] - 48;
            }
            assert(cep);
          }
          uint64_t a = (c(i, 12) & 64) ? phone(ph1) : 0,
                   d = (c(i, 12) & 128) ? phone(ph2) : 0;
          unsigned kind = 0;
          if (c(i, 9)) {
            kind = 1;
            if (c(i, 9) > 1 && b[num] == '0')
              kind = 2;
            for (unsigned k = 0; k < c(i, 9); k++)
              if (!isdigit(b[num + k]))
                kind = 3;
            num += c(i, 9);
          }
          unsigned row[] = {
              root,
              o,
              date,
              (c(i, 2) & 127) + 128 * c(i, 3),
              c(i, 4) + 256 * c(i, 5) + 65536 * c(i, 6),
              t ? 1 + c(i, 13) : 0,
              t ? c(i, 14) + 256 * c(i, 15) : 0,
              cep,
              unsigned(a),
              unsigned(d),
              unsigned((a >> 32) | ((d >> 32) << 2) | (kind << 4))};
          bool numeric = true;
          for (auto order = o; order; order /= 36)
            numeric = numeric && order % 36 <= 9;
          if (numeric) assert(fwrite(row, sizeof row, 1, out) == 1);
          q++;
        }
      }
    assert(!fclose(out));
  }
}
