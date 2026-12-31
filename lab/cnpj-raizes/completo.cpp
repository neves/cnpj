// Montagem C032 da competência 2026-12 a partir dos arquivos H032 e X008.
#include "frequencias.hpp"
#include <algorithm>
#include <array>
#include <bit>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
using namespace std;
using Byte = uint8_t;
constexpr U N = 74791845, M = (N + 7) / 8, Indice = 23227604, Base = 951824230;
template <class T> vector<T> ler(string path, L n) {
  vector<T> v(n);
  ifstream in(path, ios::binary);
  in.exceptions(ios::badbit | ios::failbit);
  in.read((char *)v.data(), sizeof(T) * n);
  return v;
}
U be(const Byte *p) {
  return (U(p[0]) << 24) | (p[1] << 16) | (p[2] << 8) | p[3];
}
U word(const Byte *p) { return p[0] * 256 + p[1]; }
#include "huffman.hpp"
#include <cassert>
struct Leitor {
  const Byte *b;
  L pos;
  U janela() {
    auto p = b + pos / 8;
    return ((L(be(p)) << 8) | p[4]) >> (8 - pos % 8);
  }
  U ler(int n, Bits *out) {
    U v = janela() >> (32 - n);
    pos += n;
    if (out)
      out->put(v, n);
    return v;
  }
};
struct Tabela {
  array<U, 33> cnt{}, ini{}, base{};
  vector<U> ordem;
  void montar(const Byte *d, U n) {
    for (U i = 0; i < n; i++)
      if (d[i])
        cnt.at(d[i])++;
    for (int i = 1; i <= 32; i++) {
      ini[i] = 2 * (ini[i - 1] + cnt[i - 1]);
      base[i] = base[i - 1] + cnt[i - 1];
    }
    auto cur = base;
    ordem.resize(n);
    for (U i = 0; i < n; i++)
      if (d[i])
        ordem[cur[d[i]]++] = i;
  }
  U ler(Leitor &r, Bits *out) {
    U x = r.janela();
    for (int i = 1; i <= 32; i++) {
      U v = x >> (32 - i), k = v - ini[i];
      if (k < cnt[i]) {
        r.pos += i;
        if (out)
          out->put(v, i);
        return ordem[base[i] + k];
      }
    }
    throw runtime_error("Huffman");
  }
};
vector<Byte> arquivo(string nome) {
  auto v = ler<Byte>(nome, filesystem::file_size(nome));
  v.resize(v.size() + 8);
  return v;
}
int main() {
  auto h = arquivo("tmp/cnpjs-huffman.bin"), x = arquivo("tmp/cnpjs-x008.bin"),
       a = arquivo("tmp/endereco-c032.bin");
  auto end = ler<uint16_t>("tmp/endereco-bits-3", N);
  auto copia = ler<Byte>("tmp/extensao-copia.bin", N);
  Bits out;
  auto &b = out.bytes;
  b = ler<Byte>("tmp/indice-raizes-esparso.bin", 15312937);
  b.reserve(1000000000);
  U p = 28878368;
  Tabela grupo, cep, delta, sit, mask[11], valor[11];
  auto add = [&](Tabela &t, U n) {
    t.montar(h.data() + p, n);
    p += n;
  };
  add(grupo, be(h.data() + Indice + 8) / 4);
  add(cep, be(h.data() + Indice + 4) / 4);
  add(delta, 65536);
  add(sit, be(h.data() + Indice + 16) / 2 + 1);
  U ho = p += 10001;
  assert(!memcmp(h.data() + Indice, "H032", 4) &&
         !memcmp(x.data() + Indice, "X008", 4));
  b.insert(b.end(), {'C', '0', '3', '2'});
  b.insert(b.end(), h.begin() + Indice + 4, h.begin() + p);
  for (int j = 0; j < 11; j++) {
    U start = p, n = be(x.data() + p);
    p += 4;
    vector<Byte> d(n);
    for (auto &l : d) {
      p += 2 + word(x.data() + p);
      l = x.at(p++);
    }
    valor[j].montar(d.data(), n);
    if (j != 8) {
      mask[j].montar(x.data() + p + 4, 256);
      p += 260;
      b.insert(b.end(), x.begin() + start, x.begin() + p);
    }
  }
  assert(be(x.data() + p) == p + 4 * M);
  vector<Byte> raiz(M), tel(M);
  ifstream in("data/cnpjs.bin", ios::binary);
  in.exceptions(ios::failbit | ios::badbit);
  L ant = 0;
  U prev = 0;
  for (U i = 0; i < N; i++) {
    Byte v[20];
    in.read((char *)v, 20);
    U r = ((L(be(v)) << 8) | v[4]) / 10000;
    L f = (L(v[12] & 3) << 32) | be(v + 13);
    if (i % 32) {
      if (r == prev && copia[i])
        raiz[i / 8] |= 1 << (i % 8);
      if (f && f == ant)
        tel[i / 8] |= 1 << (i % 8);
    }
    prev = r;
    ant = f;
  }
  auto treinar = [&](const vector<Byte> &m) {
    Campo c;
    c.freq.resize(256);
    for (Byte v : m)
      c.freq[v]++;
    c.huffman();
    Canon t(c.freq, c.depth);
    b.insert(b.end(), t.lengths.begin(), t.lengths.end());
    return t;
  };
  auto cr = treinar(raiz), ct = treinar(tel);
  constexpr U tab = 4409404;
  b.insert(b.end(), a.begin(), a.begin() + tab);
  Leitor addr{a.data(), 8ULL * tab};
  U offsets = b.size();
  b.resize(offsets + 4 * ((N + 31) / 32));
  for (U i = 0; i < N; i += 32) {
    U off = b.size();
    for (int j = 0; j < 4; j++)
      b[offsets + i / 8 + j] = off >> (24 - 8 * j);
    U fim = min(i + 32, N);
    for (U k = i; k < fim; k += 8) {
      U g = k / 8;
      cr.write(out, raiz[g]);
      ct.write(out, tel[g]);
      Leitor r{x.data(), 8ULL * be(x.data() + p + 4 * g)};
      for (int j = 0; j < 11; j++) {
        U m = j == 8 ? 255 : mask[j].ler(r, &out);
        for (U t = 0; t < 8 && k + t < N; t++)
          if (m >> t & 1) {
            bool copiar = (j == 1 || (j >= 4 && j <= 7)) && (raiz[g] >> t & 1);
            valor[j].ler(r, j == 8 || copiar ? nullptr : &out);
          }
      }
    }
    int tam = 0;
    for (U k = i; k < fim; k++)
      tam += end[k];
    while (tam) {
      int n = min(tam, 32);
      addr.ler(n, &out);
      tam -= n;
    }
    out.align();
    Leitor r{h.data(), 8ULL * be(h.data() + ho + i / 8)};
    for (U k = i; k < fim; k++) {
      if (k == i)
        r.ler(16, &out);
      else
        delta.ler(r, &out);
      sit.ler(r, &out);
      grupo.ler(r, &out);
      cep.ler(r, &out);
      Bits *dest = (tel[k / 8] >> (k % 8) & 1) ? nullptr : &out;
      if (r.ler(1, dest)) {
        if (r.ler(1, dest))
          r.ler(7, dest);
        r.ler(28, dest);
      }
    }
    out.align();
    assert((r.pos + 7) / 8 ==
           (fim < N ? be(h.data() + ho + i / 8 + 4) : h.size() - 8));
  }
  assert((addr.pos + 7) / 8 == a.size() - 8);
  cout << b.size() << endl;
  ofstream f("tmp/cnpjs-c032.bin", ios::binary);
  f.exceptions(ios::failbit | ios::badbit);
  f.write((char *)b.data(), b.size());
  f.close();
}
