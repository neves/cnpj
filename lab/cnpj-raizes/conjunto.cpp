// Simulação de Huffman canônico por campo, com dicionário textual comum.
#include "frequencias.hpp"
#include <algorithm>
#include <array>
#include <bit>
#include <cstring>
#include <fstream>
#include <iostream>
#include <unordered_set>
using namespace std;
constexpr U N = 74791845;
string readfile(string path) {
  ifstream f(path, ios::binary | ios::ate);
  f.exceptions(ios::badbit | ios::failbit);
  string s(f.tellg(), 0);
  f.seekg(0);
  f.read(s.data(), s.size());
  return s;
}
U le(const char *p) {
  U i;
  memcpy(&i, p, 4);
  return i;
}
string espacos(string_view s) {
  string r;
  bool space = false;
  for (char c : s) {
    if (c == ' ') {
      space = true;
      continue;
    }
    if (space && !r.empty())
      r += ' ';
    r += c;
    space = false;
  }
  return r;
}
bool semNumero(string_view s) {
  string key;
  for (unsigned char c : s)
    if (isalnum(c))
      key += toupper(c);
  static const unordered_set<string> termos = {
      "SN", "SNUM", "SNUMERO", "SEMNUMERO", "SEMNUM", "SNR", "SNO", "SNRO"};
  return termos.count(key);
}
struct Fonte {
  string a = readfile("tmp/x008-numeros.bin"),
         b = readfile("tmp/complementos.bin");
  vector<string> orig, num;
  vector<bool> sn;
  const char *ids, *livres;
  L tab;
  Fonte() {
    U n = le(a.data());
    size_t off = 4;
    for (U i = 0; i < n; i++) {
      U len = le(a.data() + off) & 65535;
      off += 2;
      orig.push_back(a.substr(off, len));
      off += len;
      sn.push_back(semNumero(orig.back()));
      num.push_back(sn.back() ? "S/N" : espacos(orig.back()));
    }
    ids = a.data() + off;
    livres = ids + 4 * N;
    tab = off + n;
    if (off + 4 * N + (N + 7) / 8 != a.size())
      throw runtime_error("X008");
  }
  template <class Fn> void percorrer(Fn fn) const {
    size_t p = 0;
    for (U i = 0; i < N; i++) {
      U t = (unsigned char)b.at(p++);
      fn(i, le(ids + 4 * i), string_view(b).substr(p, t));
      p += t;
    }
    if (p != b.size())
      throw runtime_error("complementos");
  }
};
// Cada espaço é implícito entre palavras. Palavras vazias mantêm espaços
// consecutivos no teste sem normalização.
template <class Fn> void words(string_view s, Fn fn) {
  size_t p = 0;
  for (;;) {
    auto z = s.find(' ', p);
    fn(s.substr(p, z - p), z == string_view::npos);
    if (z == string_view::npos)
      break;
    p = z + 1;
  }
}
struct Codes {
  Campo c;

  void init(size_t n) { c.freq.resize(n); }
  void build() { c.huffman(); }
  U width(U i) const { return max(1u, c.depth[i]); }
};
#include "contexto.hpp"
void test(const Fonte &f, bool norm, bool raros, bool contextual = false,
          int perfil = 0) {
  unordered_map<string_view, U> freq;
  string pool;
  pool.reserve(f.b.size() + 10000000);
  vector<U> pos(N + 1);
  L mudNum = 0, mudComp = 0, mud = 0, sn = 0;
  auto &nums = norm ? f.num : f.orig;
  L zeros = 0;
  string anterior;
  U ultimo = 0;
  ofstream repeticoes;
  if (perfil)
    repeticoes.open("tmp/repeticoes-" + to_string(perfil), ios::binary);
  f.percorrer([&](U i, U id, string_view s) {
    auto v = norm ? espacos(s) : string(s);
    if (perfil == 2) {
      string reduzido;
      words(v, [&](string_view w, bool fim) {
        if (w.size() > 1 && w[0] == '0' &&
            w.find_first_not_of("0123456789") == string_view::npos)
          while (w.size() > 1 && w[0] == '0')
            w.remove_prefix(1);
        reduzido += w;
        if (!fim)
          reduzido += ' ';
      });
      zeros += reduzido != v;
      v = move(reduzido);
    }
    if (perfil) {
      repeticoes.put(i && v == anterior && nums[id] == nums[ultimo]);
      anterior = v;
      ultimo = id;
    }
    bool x = nums[id] != f.orig[id], y = v != s;
    mudNum += x;
    mudComp += y;
    mud += x || y;
    sn += f.sn[id];
    pos[i] = pool.size();
    pool += v;
    freq[nums[id]]++;
    words(string_view(pool).substr(pos[i]),
          [&](string_view w, bool) { freq[w]++; });
  });
  if (perfil) {
    repeticoes.close();
    cout << "zeros=" << zeros << endl;
  }
  pos[N] = pool.size();
  cout << "norm=" << norm << " numero=" << mudNum << " complemento=" << mudComp
       << " algum=" << mud << " sn=" << sn << endl;
  auto comp = [&](U i) {
    return string_view(pool).substr(pos[i], pos[i + 1] - pos[i]);
  };
  // Uma frase frequente substitui as palavras do complemento inteiro.
  unordered_map<string_view, U> frases;
  for (U i = 0; i < N; i++) {
    auto s = comp(i);
    if (s.find(' ') != string_view::npos)
      frases[s]++;
  }
  for (auto &[s, k] : frases)
    if (k >= 100)
      freq[s] = k;
  frases.clear();
  frases.rehash(0);
  // Interna cada palavra uma vez. ID zero é reservado para escape.
  vector<U> counts(1), len(1);
  vector<string_view> textos(1);
  vector<bool> inteiro(1);
  for (auto &[s, k] : freq) {
    textos.push_back(s);
    counts.push_back(k);
    len.push_back(s.size());
    inteiro.push_back(s.find(' ') != string_view::npos && k >= 100);
    k = counts.size() - 1;
  }
  vector<U> numId;
  for (auto &s : nums)
    numId.push_back(freq.at(s));
  vector<U> stream;
  stream.reserve(130000000);
  vector<U> phrase(N);
  for (U i = 0; i < N; i++) {
    auto s = comp(i);
    if (auto it = freq.find(s); it != freq.end() && inteiro[it->second])
      phrase[i] = it->second;
    words(s, [&](string_view w, bool fim) {
      stream.push_back(2 * freq.at(w) + fim);
    });
  }
  freq.clear();
  freq.rehash(0);
  if (contextual) {
    testarContextos(f, counts, textos, numId, stream, phrase, perfil);
    return;
  }
  for (int lim : {10, 100, 1000}) {
    for (int modo = 0; modo <= 3; modo++) {
      if (raros && modo != 3)
        continue;
      if (lim != 100 && modo != 3)
        continue;
      // 0: uma árvore; 1: duas; 2: número/início/restante; 3: frases.
      int arvores = min(modo + 1, 3);
      vector<U> id(counts.size());
      U maxid = 0;
      L tabela = 4;
      for (U k = 1; k < counts.size(); k++)
        if (counts[k] >= U(lim) && (!inteiro[k] || modo == 3)) {
          id[k] = ++maxid;
          tabela += 1 + len[k];
        }
      array<Codes, 3> c;
      for (int j = 0; j < arvores; j++) {
        c[j].init(2 * (maxid + 1));
        tabela += 2 * (maxid + 1);
      }
      // Para escapes, compare o literal, o inteiro decimal com largura e
      // um Huffman de bytes com terminador. Zeros iniciais são preservados.
      Codes chars;
      chars.init(257);
      vector<U> decimal(counts.size()), compacto(counts.size());
      int64_t total = 0, numeros = 0, bytes = 0;
      for (int pass = 0; pass < 2; pass++) {
        U bits = 0;
        int difNum = 0, difBytes = 0;
        size_t p = 0;
        auto emitir = [&](int j, U k, bool fim) {
          U s = 2 * id[k] + fim;
          if (pass == 0) {
            c[j].c.freq[s]++;
            if (raros && !id[k]) {
              chars.c.freq[0]++;
              for (unsigned char ch : textos[k])
                chars.c.freq[1 + ch]++;
            }
          } else {
            U literal = id[k] ? 0 : 8 * (1 + len[k]);
            bits += c[j].width(s) + literal;
            if (raros && !id[k]) {
              difNum += int(decimal[k]) - int(literal);
              difBytes += int(compacto[k]) - int(literal);
            }
          }
        };
        for (U i = 0; i < N; i++) {
          emitir(0, numId[le(f.ids + 4 * i)], true);
          int j = min(1, arvores - 1);
          if (modo == 3 && phrase[i] && id[phrase[i]]) {
            emitir(j, phrase[i], true);
            while (!(stream[p++] & 1)) {
            }
          } else
            for (;;) {
              U w = stream[p++];
              emitir(j, w / 2, w & 1);
              if (w & 1)
                break;
              j = arvores - 1;
            }
          if (pass && (i % 8 == 7 || i + 1 == N)) {
            auto custo = [&](int delta) {
              return (int(bits) + delta + 7 - (unsigned char)f.livres[i / 8] +
                      256) /
                         8 -
                     32;
            };
            total += custo(0);
            if (raros) {
              numeros += custo(difNum);
              bytes += custo(difBytes);
            }
            difNum = difBytes = 0;
            bits = 0;
          }
        }
        if (p != stream.size())
          throw runtime_error("palavras");
        if (!pass && raros) {
          chars.build();
          for (U k = 1; k < counts.size(); k++)
            if (!id[k]) {
              auto v = textos[k];
              U d = 1;
              if (!v.empty() && v.size() <= 9 &&
                  v.find_first_not_of("0123456789") == string_view::npos) {
                for (size_t j = 0; j < v.size(); j++)
                  d *= 10;
                decimal[k] = 5 + bit_width(d - 1);
              } else
                decimal[k] = 9 + 8 * v.size();
              compacto[k] = chars.width(0);
              for (unsigned char ch : v)
                compacto[k] += chars.width(1 + ch);
            }
        }
        if (!pass)
          for (int j = 0; j < arvores; j++)
            c[j].build();
      }
      if (raros)
        cout << "lim=" << lim
             << " decimal=" << 951824230 - f.tab + tabela + numeros
             << " bytes=" << 951824230 - f.tab + tabela + bytes + 257 << endl;
      cout << "norm=" << norm << " modo=" << modo << " lim=" << lim
           << " entradas=" << maxid << " tabela=" << tabela
           << " total=" << 951824230 - f.tab + tabela + total << endl;
    }
  }
}
int main(int argc, char **argv) {
  Fonte f;
  if (argc == 2 && string(argv[1]) == "c032") {
    test(f, true, true, true, 3);
    return 0;
  }
  if (argc == 2 && string(argv[1]) == "blocos") {
    for (int perfil : {1, 2})
      test(f, true, true, true, perfil);
    return 0;
  }
  if (argc == 2 && string(argv[1]) == "contexto") {
    test(f, true, true, true);
    return 0;
  }
  if (argc == 2 && string(argv[1]) == "raros") {
    test(f, true, true);
    return 0;
  }
  test(f, false, false);
  test(f, true, false);
}
