// Acrescenta dez campos ao H008. Execute depois de campos.cpp.
#include "frequencias.hpp"
#include <algorithm>
#include <array>
#include <cassert>
#include <chrono>
#include <fcntl.h>
#include <fstream>
#include <sys/mman.h>
#include <unistd.h>
using Byte = unsigned char;
struct Huff {
  vector<U> counts, depth;
  Huff(vector<U> f) : counts(move(f)) {
    Campo c;
    c.freq = counts;
    c.huffman();
    depth = move(c.depth);
  }
  L bits() const {
    L n = 0;
    for (U i = 0; i < counts.size(); i++)
      n += L(counts[i]) * max(1u, depth[i]);
    return n;
  }
};
#include "huffman.hpp"
const Byte *mapa(const char *file, L size) {
  int fd = open(file, O_RDONLY);
  if (fd < 0 || L(lseek(fd, 0, SEEK_END)) != size)
    throw runtime_error(file);
  auto ptr = mmap(nullptr, size, PROT_READ, MAP_PRIVATE, fd, 0);
  close(fd);
  if (ptr == MAP_FAILED)
    throw runtime_error(file);
  return (const Byte *)ptr;
}
U be(const Byte *p) {
  return U(p[0]) << 24 | U(p[1]) << 16 | U(p[2]) << 8 | p[3];
}
int dia(string s) {
  using namespace chrono;
  if (s.size() != 8 || s.find_first_not_of("0123456789") != string::npos)
    return -1;
  int x = stoi(s);
  year_month_day d{year(x / 10000), month(x / 100 % 100), day(x % 100)};
  if (!d.ok())
    return -1;
  return (sys_days(d) - sys_days(year(1890) / 1 / 1)).count();
}
constexpr U N = 74791845, B = (N + 7) / 8;
using Row = array<U, 11>;
struct Coluna {
  vector<string> val;
  vector<U> freq;
  vector<int> dias;
  U moda;
};
Coluna col[11];
// Variações de data: valor absoluto, diferença para abertura,
// diferença para outra data e cópia de uma data já disponível.
struct Datas {
  vector<U> hist[4];
  int modo = 0;
  L antes = 0, igual = 0, depois = 0;
  Datas() {
    for (auto &h : hist)
      h.resize(262144);
  }
  void contar(int d, int ab, int ref, U id) {
    if (d < 0)
      return;
    if (d < ab)
      antes++;
    else if (d == ab)
      igual++;
    else
      depois++;
    hist[0][id]++;
    hist[1][65536 + d - ab]++;
    hist[2][ref < 0 ? 131072 + id : 65536 + d - ref]++;
    hist[3][d == ab ? 0 : d == ref ? 1 : id + 2]++;
  }
  // O cálculo compara os bits dos símbolos presentes (máscara comum).
  void escolher(int j) {
    L best = UINT64_MAX;
    printf("data %d antes=%lu igual=%lu depois=%lu bits:", j, antes, igual,
           depois);
    for (int m = 0; m < 4; m++) {
      Huff h(hist[m]);
      L cost = h.bits();
      U codigos =
          count_if(h.counts.begin(), h.counts.end(), [](U x) { return x > 0; });
      printf(" %lu", cost);
      cost += codigos * 10ULL * 8;
      if (cost < best) {
        best = cost;
        modo = m;
      }
    }
    printf(" modo=%d\n", modo);
  }
};
int main() {
  auto rows = (const Row *)mapa("tmp/h008-simbolos.bin", N * sizeof(Row));
  auto base = mapa("data/cnpjs.bin", 20ULL * N);
  auto src = mapa("tmp/cnpjs-huffman-8.bin", 702302989);
  ifstream dict("tmp/h008-valores.bin", ios::binary);
  dict.exceptions(ios::failbit | ios::badbit);
  auto numero = [&]() {
    U n;
    dict.read((char *)&n, 4);
    return n;
  };
  for (auto &c : col) {
    c.val.resize(numero());
    c.freq.resize(c.val.size());
    for (auto &s : c.val) {
      s.resize(numero());
      dict.read(s.data(), s.size());
      c.dias.push_back(dia(s));
    }
  }
  Datas estudos[6];
  auto referencia = [](int j, const Row &r, const Byte *p) {
    // Referência alternativa: situação cadastral para 3 e 4,
    // opção pelo Simples para 5 e 6, exclusão do Simples para 7.
    if (j == 3 || j == 4)
      return int(p[18] * 256 + p[19]);
    int k = j == 7 ? 5 : 4;
    return col[k].dias[r[k]];
  };
  for (U i = 0; i < N; i++) {
    const Byte *p = base + 20ULL * i;
    int ab = p[5] * 256 + p[6];
    auto &r = rows[i];
    for (int j = 0; j < 11; j++)
      col[j].freq.at(r[j])++;
    for (int j = 3; j <= 7; j++) {
      int d = col[j].dias[r[j]];
      if (d >= 65535)
        throw runtime_error("Data fora da faixa");
      estudos[j - 3].contar(d, ab, referencia(j, r, p), r[j]);
    }
    if ((p[7] & 7) == 4) {
      int d = p[18] * 256 + p[19];
      if (d != 65535)
        estudos[5].contar(d, ab, -1, d);
    }
  }
  for (int j = 3; j <= 8; j++)
    estudos[j - 3].escolher(j);
  fflush(stdout);
  // Para cada data, traduza o símbolo da origem num token reversível.
  vector<U> trans[5];
  for (int j = 3; j <= 7; j++) {
    auto &c = col[j];
    auto &t = trans[j - 3];
    t.resize(262144);
    vector<string> tokens = c.val;
    auto &e = estudos[j - 3];
    for (U k = 0; k < 262144; k++)
      if (e.hist[e.modo][k]) {
        if (e.modo == 0)
          t[k] = k;
        else if (e.modo == 3 && k >= 2)
          t[k] = k - 2;
        else if (e.modo == 2 && k >= 131072)
          t[k] = k - 131072;
        else {
          t[k] = tokens.size();
          tokens.push_back(e.modo == 3 ? (k ? "R0" : "A0")
                                       : string(e.modo == 1 ? "A" : "R") +
                                             to_string(int(k) - 65536));
        }
      }
    c.val = move(tokens);
    c.freq.assign(c.val.size(), 0);
  }
  auto simbolo = [&](U i, int j) {
    auto &r = rows[i];
    U id = r[j];
    if (j < 3 || j > 7)
      return id;
    int d = col[j].dias[id];
    if (d < 0)
      return id;
    auto p = base + 20ULL * i;
    int ab = p[5] * 256 + p[6], ref = referencia(j, r, p);
    int modo = estudos[j - 3].modo;
    U k = modo == 0   ? id
          : modo == 1 ? 65536 + d - ab
          : modo == 2 ? (ref < 0 ? 131072 + id : 65536 + d - ref)
                      : (d == ab    ? 0
                         : d == ref ? 1
                                    : id + 2);
    return trans[j - 3][k];
  };
  for (U i = 0; i < N; i++)
    for (int j = 3; j <= 7; j++)
      col[j].freq[simbolo(i, j)]++;
  for (auto &c : col)
    c.moda = max_element(c.freq.begin(), c.freq.end()) - c.freq.begin();
  auto mask = [&](U i, int j) {
    U m = 0;
    for (U k = i; k < min(i + 8, N); k++)
      if (simbolo(k, j) != col[j].moda)
        m |= 1 << (k - i);
    return m;
  };
  vector<vector<U>> masks(11, vector<U>(256));
  for (U i = 0; i < N; i += 8)
    for (int j = 0; j < 11; j++)
      if (j != 8)
        masks[j][mask(i, j)]++;
  U idx = 97658 * 136 + 3 * be(src + 97657 * 136 + 4);
  assert(be(src + idx) == 0x48303038);
  U offsets = idx + 20;
  for (int j = 1; j <= 4; j++)
    offsets += be(src + idx + 4 * j);
  offsets += be(src + idx + 8) / 4 + be(src + idx + 4) / 4 + 65536 +
             be(src + idx + 16) / 2 + 1 + 10001;
  assert(be(src + offsets) == offsets + 4 * B);
  Bits out;
  out.bytes.reserve(1200000000);
  out.bytes.insert(out.bytes.end(), src, src + offsets);
  out.bytes[idx] = 'X';
  vector<Canon> symbols, flags;
  for (int j = 0; j < 11; j++) {
    auto &c = col[j];
    out.put(c.val.size(), 32);
    if (j != 8)
      c.freq[c.moda] = 0;
    symbols.emplace_back(Huff(c.freq));
    flags.emplace_back(Huff(masks[j]));
    if (j == 8) {
      L bits = 0, tabela = 4;
      for (U k = 0; k < c.freq.size(); k++) {
        bits += L(c.freq[k]) * symbols[j].lengths[k];
        tabela += 3 + c.val[k].size();
      }
      printf("numero: %lu bits e %lu bytes de tabela\n", bits, tabela);
    }
    for (U k = 0; k < c.val.size(); k++) {
      auto &s = c.val[k];
      out.put(s.size(), 16);
      out.bytes.insert(out.bytes.end(), s.begin(), s.end());
      out.put(symbols[j].lengths[k], 8);
    }
    if (j != 8) {
      out.put(c.moda, 32);
      for (Byte d : flags[j].lengths)
        out.put(d, 8);
    }
  }
  U index = out.bytes.size();
  out.bytes.resize(index + 4 * B);
  for (U i = 0; i < N; i += 8) {
    U pos = out.bytes.size();
    for (int k = 0; k < 4; k++)
      out.bytes[index + 4 * (i / 8) + k] = pos >> (24 - k * 8);
    for (int j = 0; j < 11; j++) {
      U m = j == 8 ? 255 : mask(i, j);
      if (j != 8)
        flags[j].write(out, m);
      for (U k = i; k < min(i + 8, N); k++)
        if (m >> (k - i) & 1)
          symbols[j].write(out, simbolo(k, j));
    }
    out.align();
    U ini = be(src + offsets + 4 * (i / 8)),
      fim = i + 8 < N ? be(src + offsets + 4 * (i / 8 + 1)) : 702302989;
    out.bytes.insert(out.bytes.end(), src + ini, src + fim);
  }
  ofstream file("tmp/cnpjs-x008.bin", ios::binary);
  file.exceptions(ios::badbit | ios::failbit);
  file.write((char *)out.bytes.data(), out.bytes.size());
  file.close();
  printf("bytes %zu\n", out.bytes.size());
}
