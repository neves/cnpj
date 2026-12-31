// Medição de espaço de C102. Executar na raiz do projeto.
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <queue>
#include <vector>
#include <zstd.h>
using namespace std;
using U = uint32_t;
using L = uint64_t;
using Byte = unsigned char;
vector<Byte> b;
U get(size_t p, int n = 4) {
  U x = 0;
  while (n--)
    x = x * 256 + b.at(p++);
  return x;
}
const U endTable = 97657 * 136;
const U nddd = 67;
struct Row {
  U cep, group, a, s, hi, lo;
};
U start, tail, ceps, n;
Row readrow(U i) {
  U p = start + i * 12, x = get(p), y = get(p + 4), r = tail + 6 * i / 8;
  U g = (b[r] + 256 * (r + 1 < b.size() ? b[r + 1] : 0)) >> (6 * i % 8);
  return {x >> 11, (x & 2047) | ((g & 63) << 11),
          y >> 17, (y >> 2) & 32767,
          y & 3,   get(p + 8)};
}
struct Huff {
  vector<L> counts;
  vector<int> depth;
  Huff(int size) : counts(size) {}
  L build() {
    using Item = pair<L, int>;
    priority_queue<Item, vector<Item>, greater<Item>> q;
    vector<int> parent(counts.size(), -1);
    for (int i = 0; i < (int)counts.size(); i++)
      if (counts[i])
        q.emplace(counts[i], i);
    L cost = 0;
    while (q.size() > 1) {
      auto a = q.top();
      q.pop();
      auto c = q.top();
      q.pop();
      parent[a.second] = parent[c.second] = parent.size();
      q.emplace(a.first + c.first, parent.size());
      parent.push_back(-1);
      cost += a.first + c.first;
    }
    depth.resize(parent.size());
    for (int i = int(parent.size()) - 1; i >= 0; i--)
      if (parent[i] >= 0)
        depth[i] = 1 + depth[parent[i]];
    printf("Huffman %zu: %.4f bits, max %d\n", counts.size(), double(cost) / n,
           *max_element(depth.begin(), depth.end()));
    return cost;
  }
};
#include "huffman.hpp"
int main(int argc, char **argv) {
  const bool gerar = argc >= 2 && string(argv[1]) == "gerar";
  const string tamanho = argc == 3 ? argv[2] : (gerar ? "8" : "32");
  if (argc > 3 || (argc > 1 && !gerar) ||
      (tamanho != "4" && tamanho != "8" && tamanho != "16" && tamanho != "32" &&
       tamanho != "64")) {
    fprintf(stderr, "Uso: estrategias [gerar [4|8|16|32|64]]\n");
    return 2;
  }
  const U registros = stoi(tamanho);
  const string destino = "tmp/cnpjs-huffman" +
                         (registros == 32 ? string() : "-" + tamanho) + ".bin";
  ifstream in("tmp/cnpjs-compacto.bin", ios::binary | ios::ate);
  assert(in);
  b.resize(in.tellg());
  in.seekg(0);
  in.read((char *)b.data(), b.size());
  assert(in);
  U other = get(endTable + 4);
  n = other + get(endTable);
  U idx = endTable + 136 + 3 * other;
  assert(get(idx) == 0x43313032);
  ceps = idx + 20;
  start = ceps;
  for (int i = 1; i <= 4; i++)
    start += get(idx + i * 4);
  tail = start + 12 * n;
  assert(tail + (n * 6 + 7) / 8 == b.size());
  Huff group(get(idx + 8) / 4), a(get(idx + 12) / 2), s(get(idx + 16) / 2),
      cep(get(idx + 4) / 4);
  vector<array<U, nddd>> freq(10001);
  auto prefix = [](U c) { return min(10000u, get(ceps + c * 4) / 10000); };
  // Em cada bloco a data inicial é absoluta. O símbolo extra
  // da situação permite copiar a data de abertura do mesmo registro.
  Huff delta(65536), status(s.counts.size() + 1);
  auto dataA = [&](U id) {
    return get(ceps + get(idx + 4) + get(idx + 8) + 2 * id, 2);
  };
  auto dataS = [&](U id) {
    return get(ceps + get(idx + 4) + get(idx + 8) + get(idx + 12) + 2 * id, 2);
  };
  U prev = 0;
  U present = 0, same = 0;
  for (U i = 0; i < n; i++) {
    auto x = readrow(i);
    group.counts[x.group]++;
    a.counts[x.a]++;
    s.counts[x.s]++;
    cep.counts[x.cep]++;
    L t = (L(x.hi) << 32) + x.lo;
    if (t) {
      present++;
      freq[prefix(x.cep)].at((t - 1) / 200000000)++;
    }
    U d = dataA(x.a);
    if (i % registros)
      delta.counts[(d - prev) & 65535]++;
    bool eq = d == dataS(x.s);
    same += eq;
    status.counts[eq ? s.counts.size() : x.s]++;
    prev = d;
  }
  vector<U> predict;
  for (auto &f : freq)
    predict.push_back(max_element(f.begin(), f.end()) - f.begin());
  printf("n %u present %u same date %u start %u\n", n, present, same, start);
  group.build();
  a.build();
  s.build();
  cep.build();
  delta.build();
  status.build();
  if (gerar) {
    Canon cg(group), cc(cep), cd(delta), cs(status);
    Bits out;
    out.bytes.reserve(800000000);
    out.bytes.insert(out.bytes.end(), b.begin(), b.begin() + start);
    out.bytes[idx] = 'H';
    out.bytes[idx + 1] = '0';
    out.bytes[idx + 2] = '0' + registros / 10;
    out.bytes[idx + 3] = '0' + registros % 10;
    for (auto c : {&cg, &cc, &cd, &cs})
      out.bytes.insert(out.bytes.end(), c->lengths.begin(), c->lengths.end());
    for (auto p : predict)
      out.bytes.push_back(p);
    size_t offsets = out.bytes.size();
    out.bytes.resize(offsets + 4 * ((n + registros - 1) / registros));
    for (U i = 0; i < n; i++) {
      auto x = readrow(i);
      U d = dataA(x.a);
      if (i % registros == 0) {
        out.align();
        if (out.bytes.size() > UINT32_MAX)
          throw runtime_error("Offset excedido");
        U pos = out.bytes.size();
        for (int j = 0; j < 4; j++)
          out.bytes[offsets + 4 * (i / registros) + j] =
              Byte(pos >> (24 - 8 * j));
        out.put(d, 16);
      } else
        cd.write(out, (d - prev) & 65535);
      prev = d;
      cs.write(out, d == dataS(x.s) ? s.counts.size() : x.s);
      cg.write(out, x.group);
      cc.write(out, x.cep);
      L t = (L(x.hi) << 32) + x.lo;
      out.put(t != 0, 1);
      if (t) {
        U ddd = (t - 1) / 200000000;
        bool wrong = ddd != predict[prefix(x.cep)];
        out.put(wrong, 1);
        if (wrong)
          out.put(ddd, 7);
        out.put((t - 1) % 200000000, 28);
      }
    }
    out.align();
    ofstream file(destino + ".tmp", ios::binary);
    file.exceptions(ios::badbit | ios::failbit);
    file.write((const char *)out.bytes.data(), out.bytes.size());
    file.close();
    if (rename((destino + ".tmp").c_str(), destino.c_str()))
      throw runtime_error("Falha ao publicar arquivo local");
    printf("H%03u: %zu bytes\n", registros, out.bytes.size());
    return 0;
  }
  const U block = 512;
  vector<Byte> raw(block * 13), col(block * 15),
      compressed(ZSTD_compressBound(col.size())), decoded(col.size());
  L zraw = start + 12929, zcol = zraw;
  // 1 byte de comprimento por símbolo, tabela DDD e JSON externo.
  L base = start + 12929 + group.counts.size() + a.counts.size() +
           s.counts.size() + cep.counts.size() + predict.size();
  L hd = base - a.counts.size() + 65536 + 1, dbits = 0;
  L h[3] = {base, base, base}, bits[3] = {}, miss = 0;
  for (U first = 0; first < n; first += block) {
    U m = min(n - first, block);
    for (U j = 0; j < m; j++) {
      U i = first + j;
      auto x = readrow(i);
      L t = (L(x.hi) << 32) + x.lo;
      bool wrong = t && (t - 1) / 200000000 != predict[prefix(x.cep)];
      miss += wrong;
      U size = group.depth[x.group] + a.depth[x.a] + s.depth[x.s] +
               cep.depth[x.cep] + 1 + (t ? 29 : 0) + (wrong ? 7 : 0);
      U d = dataA(x.a);
      dbits += size - a.depth[x.a] - s.depth[x.s] +
               (i % registros ? delta.depth[(d - prev) & 65535] : 16) +
               status.depth[d == dataS(x.s) ? s.counts.size() : x.s];
      prev = d;
      if ((i + 1) % 32 == 0 || i + 1 == n) {
        hd += 4 + (dbits + 7) / 8;
        dbits = 0;
      }
      for (int k = 0; k < 3; k++) {
        bits[k] += size;
        if ((i + 1) % (8u << (2 * k)) == 0 || i + 1 == n) {
          h[k] += 4 + (bits[k] + 7) / 8;
          bits[k] = 0;
        }
      }
      // Zstd sobre os bytes originais e sobre os índices separados por planos
      // de bytes.
      U vals[] = {x.cep, x.group, x.a, x.s, x.hi, x.lo};
      int widths[] = {3, 3, 2, 2, 1, 4};
      int plane = 0;
      for (int k = 0; k < 6; k++)
        for (int d = 0; d < widths[k]; d++)
          col[(plane++) * m + j] = vals[k] >> (8 * d);
    }
    U len = m * 12 + (m * 6 + 7) / 8;
    copy_n(b.data() + start + first * 12, m * 12, raw.data());
    copy_n(b.data() + tail + first * 6 / 8, len - m * 12, raw.data() + m * 12);
    auto measure = [&](vector<Byte> &src, U bytes) {
      auto z = ZSTD_compress(compressed.data(), compressed.size(), src.data(),
                             bytes, 3);
      assert(!ZSTD_isError(z));
      assert(ZSTD_decompress(decoded.data(), decoded.size(), compressed.data(),
                             z) == bytes);
      assert(equal(src.begin(), src.begin() + bytes, decoded.begin()));
      return z + 4;
    };
    zraw += measure(raw, len);
    zcol += measure(col, m * 15);
  }
  printf("delta32 %lu fixed96 %lu\n", hd,
         start + 12929 + 10001 + 12UL * n + 5 * miss);
  printf("miss %lu h8 %lu h32 %lu h128 %lu zraw %lu zcol %lu\n", miss, h[0],
         h[1], h[2], zraw, zcol);
}
