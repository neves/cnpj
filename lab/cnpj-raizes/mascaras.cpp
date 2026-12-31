// Compara Huffman simples com uma máscara Huffman de oito posições
// que indica onde o símbolo difere da moda da coluna.
#include "frequencias.hpp"
#include <algorithm>
#include <array>
#include <fcntl.h>
#include <fstream>
#include <sys/mman.h>
#include <unistd.h>
constexpr U N = 74791845, C = 11;
using Row = array<U, C>;
int main() {
  ifstream r("tmp/h008-custos.txt");
  string name;
  L distinct, presentes, tab[10], simples[10];
  for (int j = 0; j < 10; j++)
    if (!(r >> name >> distinct >> presentes >> tab[j] >> simples[j]))
      throw runtime_error("custos");
  int fd = open("tmp/h008-simbolos.bin", O_RDONLY);
  if (fd < 0 || lseek(fd, 0, SEEK_END) != sizeof(Row) * N)
    throw runtime_error("simbolos");
  auto rows = (const Row *)mmap(nullptr, N * sizeof(Row), PROT_READ,
                                MAP_PRIVATE, fd, 0);
  if (rows == MAP_FAILED)
    throw runtime_error("mmap");
  Campo orig[C], resto[C], mask[C];
  U moda[C];
  for (U i = 0; i < N; i++)
    for (U j = 0; j < C; j++) {
      auto &f = orig[j].freq;
      U x = rows[i][j];
      if (x >= f.size())
        f.resize(x + 1);
      f[x]++;
    }
  for (U j = 0; j < C; j++) {
    orig[j].huffman();
    auto &f = orig[j].freq;
    moda[j] = max_element(f.begin(), f.end()) - f.begin();
    resto[j].freq = f;
    resto[j].freq[moda[j]] = 0;
    resto[j].huffman();
    mask[j].freq.resize(256);
  }
  auto mascara = [&](U i, U j) {
    U m = 0;
    for (U k = i; k < min(N, i + 8); k++)
      if (rows[k][j] != moda[j])
        m |= 1 << (k - i);
    return m;
  };
  for (U i = 0; i < N; i += 8)
    for (U j = 0; j < C; j++)
      mask[j].freq[mascara(i, j)]++;
  for (auto &c : mask)
    c.huffman();
  ifstream folgas("tmp/h008-folgas.bin", ios::binary);
  L custo[10] = {};
  // Compara o custo global de cada coluna, incluindo a tabela da máscara.
  auto bitsTotais = [](const Campo &c) {
    L n = 0;
    for (U i = 0; i < c.freq.size(); i++)
      n += L(c.freq[i]) * c.depth[i];
    return n;
  };
  bool usar[C];
  L tabelas[10] = {};
  for (U j = 0; j < C; j++) {
    usar[j] = bitsTotais(mask[j]) + bitsTotais(resto[j]) + 260 * 8 <
              bitsTotais(orig[j]);
    if (usar[j])
      tabelas[min(j, 9u)] += 260;
    printf("coluna %u mascara %d\n", j, usar[j]);
  }
  L custos[1024] = {};
  const int cenarios[] = {1023, 767, 511, 255, 3,   12,  240, 768, 15,
                          271,  527, 783, 259, 515, 771, 268, 524, 780};

  for (U i = 0; i < N; i += 8) {
    int pad = folgas.get();
    if (pad < 0 || pad > 7)
      throw runtime_error("folgas");
    U melhor[10] = {}, bits[10] = {};
    for (U j = 0; j < C; j++) {
      U m = mask[j].depth[mascara(i, j)], s = 0;
      for (U k = i; k < min(N, i + 8); k++) {
        U v = rows[k][j];
        s += orig[j].depth[v];
        if (v != moda[j])
          m += resto[j].depth[v];
      }
      bits[min(j, 9u)] += m;
      melhor[min(j, 9u)] += usar[j] ? m : s;
    }
    for (int c : cenarios) {
      U soma = 0;
      for (int j = 0; j < 10; j++)
        if (c >> j & 1)
          soma += melhor[j];
      custos[c] += (soma + 7 - pad) / 8;
    }
    for (int j = 0; j < 10; j++)
      custo[j] += (bits[j] + 7 - pad) / 8;
  }
  for (int j = 0; j < 10; j++) {

    printf("%d %lu %lu\n", j, simples[j],
           custo[j] + tab[j] + 260 * (j == 9 ? 2 : 1));
  }
  for (int c : cenarios) {
    for (int j = 0; j < 10; j++)
      if (c >> j & 1)
        custos[c] += tab[j] + tabelas[j];
    printf("cenario %d %lu\n", c, custos[c] + 702315918);
  }
}
