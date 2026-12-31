// Tamanho por bloco de oito. Símbolo zero termina o complemento.
#include "frequencias.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string_view>
using F = unordered_map<string_view, U>;
int tipo(unsigned char c) {
  return c >= '0' && c <= '9' ? 0 : c == ' ' ? 1 : 2;
}
template <class Fn> void separar(string_view s, Fn fn) {
  for (size_t a = 0; a < s.size();) {
    size_t z = a + 1;
    while (z < s.size() && tipo(s[a]) == tipo(s[z]))
      z++;
    fn(s.substr(a, z - a));
    a = z;
  }
}
int main() {
  ifstream in("tmp/complementos.bin", ios::binary | ios::ate);
  if (!in)
    throw runtime_error("origem");
  string b(in.tellg(), 0);
  in.seekg(0);
  in.read(b.data(), b.size());
  F freq;
  Campo bytes;
  bytes.freq.resize(257);
  auto percorrer = [&](auto fn) {
    U i = 0;
    for (size_t a = 0; a < b.size();) {
      U t = (unsigned char)b[a++];
      if (a + t > b.size())
        throw runtime_error("truncado");
      fn(string_view(b.data() + a, t), i++);
      a += t;
    }
    if (i != 74791845)
      throw runtime_error("quantidade");
  };
  percorrer([&](string_view s, U) {
    bytes.freq[0]++;
    for (unsigned char c : s)
      bytes.freq[c + 1]++;
    separar(s, [&](string_view v) {
      if (v.size() > 1)
        freq[v]++;
    });
  });
  bytes.huffman();
  F ids;
  Campo tokens;
  tokens.freq.resize(257);
  L tabela = 257 + 4;
  for (auto [v, n] : freq)
    if (n >= 100) {
      ids[v] = tokens.freq.size();
      tokens.freq.push_back(n);
      tabela += v.size() + 2;
    }
  percorrer([&](string_view s, U) {
    tokens.freq[0]++;
    separar(s, [&](string_view v) {
      if (!ids.count(v))
        for (unsigned char c : v)
          tokens.freq[c + 1]++;
    });
  });
  tokens.huffman();
  L custo = 257, custoT = tabela;
  U a = 0, z = 0;
  percorrer([&](string_view s, U i) {
    a += bytes.depth[0];
    z += tokens.depth[0];
    for (unsigned char c : s)
      a += bytes.depth[c + 1];
    separar(s, [&](string_view v) {
      auto it = ids.find(v);
      if (it != ids.end())
        z += tokens.depth[it->second];
      else
        for (unsigned char c : v)
          z += tokens.depth[c + 1];
    });
    if (i % 8 == 7 || i + 1 == 74791845) {
      custo += (a + 7) / 8;
      custoT += (z + 7) / 8;
      a = z = 0;
    }
  });
  cout << "bytes " << custo << " tokens " << custoT << " entradas "
       << ids.size() << " tabela " << tabela << " total " << 951824230 + custoT
       << endl;
}
