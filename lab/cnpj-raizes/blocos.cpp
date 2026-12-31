// Dimensionamento do formato completo. Arquivos intermediários little-endian.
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
struct H {
  vector<Byte> b;
  U bloco, grupo, cep, delta, sit, pred, offsets;
  L bytes;
  H(U tam) : bloco(tam) {
    string path = "tmp/cnpjs-huffman" +
                  (tam == 32 ? string() : "-" + to_string(tam)) + ".bin";
    bytes = filesystem::file_size(path);
    grupo = 28878368;
    b = ler<Byte>(path, grupo + 1500000);
    auto p = b.data() + Indice;
    cep = grupo + be(p + 8) / 4;
    delta = cep + be(p + 4) / 4;
    sit = delta + 65536;
    pred = sit + be(p + 16) / 2 + 1;
    offsets = pred + 10001;
    if (be(b.data() + offsets) != offsets + 4 * ((N + tam - 1) / tam))
      throw runtime_error("offsets");
  }
};
// Diretório de 12 bytes por página: contadores originais e descritor
// (tipo no byte superior e deslocamento em 24 bits). As exceções têm 10 bits.
L esparso(const H &h) {
  constexpr U dir = 97658 * 12;
  vector<Byte> result(dir);
  L payload = 0;
  auto descritor = [&](U i, U tipo) {
    auto dest = result.data() + i * 12;
    memcpy(dest, h.b.data() + 136 * i, 8);
    dest[8] = tipo;
    for (int k = 0; k < 3; k++)
      dest[9 + k] = payload >> (16 - 8 * k);
  };
  array<U, 4> tipos{};
  for (U i = 0; i < 97657; i++) {
    auto p = h.b.data() + 136 * i;
    U n = 0;
    for (U j = 8; j < 136; j++)
      n += popcount(p[j]);
    if (n != be(p + 136) - be(p))
      throw runtime_error("bitmap");
    U t = (min(n, 1024 - n) * 10 + 7) / 8;
    U tipo = t >= 128 ? 0 : n > 512 ? 2 : 1;
    descritor(i, tipo);
    if (!tipo)
      result.insert(result.end(), p + 8, p + 136);
    else {
      U acc = 0, bits = 0;
      for (U k = 0; k < 1024; k++) {
        bool tem = (be(p + 8 + 4 * (k / 32)) >> (k % 32)) & 1;
        if (tem != (tipo == 1))
          continue;
        acc = (acc << 10) | k;
        bits += 10;
        while (bits >= 8) {
          bits -= 8;
          result.push_back(Byte(acc >> bits));
        }
      }
      if (bits)
        result.push_back(Byte(acc << (8 - bits)));
    }
    payload += min(t, 128u);
    tipos[n == 0 ? 0 : n == 1024 ? 1 : t < 128 ? 2 : 3]++;
  }
  if (payload >= 1 << 24)
    throw runtime_error("descritor");
  L total = payload + 97658 * 12 + Indice - 97658 * 136;
  descritor(97657, 0);
  result.insert(result.end(), h.b.begin() + 97658 * 136, h.b.begin() + Indice);
  if (result.size() != total)
    throw runtime_error("tamanho");
  const char *nome = "tmp/indice-raizes-esparso.bin";
  ofstream out(nome, ios::binary);
  out.exceptions(ios::badbit | ios::failbit);
  out.write((const char *)result.data(), result.size());
  out.close();
  auto raw = ler<Byte>(nome, total);
  for (U i = 0; i < 97657; i++) {
    auto q = raw.data() + 12 * i;
    auto pag = h.b.data() + 136 * i;
    if (memcmp(q, pag, 8))
      throw runtime_error("contadores");
    U n = be(q + 12) - be(q);
    auto dados = raw.data() + dir + (be(q + 8) & 0xffffff);
    if (!q[8]) {
      if (memcmp(dados, pag + 8, 128))
        throw runtime_error("denso");
      continue;
    }
    array<U, 32> bits{};
    if (q[8] == 2)
      bits.fill(~0u);
    for (U j = 0; j < min(n, 1024 - n); j++) {
      U pos = j * 10;
      U k = (word(dados + pos / 8) >> (6 - pos % 8)) & 1023;
      bits[k / 32] ^= 1u << (k % 32);
    }
    for (U j = 0; j < 32; j++)
      if (bits[j] != be(pag + 8 + j * 4))
        throw runtime_error("lista");
  }
  if (memcmp(raw.data() + dir + payload, h.b.data() + 97658 * 136,
             Indice - 97658 * 136))
    throw runtime_error("ordens");
  cout << "paginas vazias cheias listas densas ";
  for (U v : tipos)
    cout << v << " ";
  cout << "indice=" << total << endl;
  return Indice - total;
}
struct Meta {
  Byte flags, telefone;
}; // mesma raiz, mesmo CEP, telefone repetido
struct Mascara {
  vector<Byte> m;
  Campo freq;
  Mascara() : m(M) { freq.freq.resize(256); }
  U custo(U k) { return max(1u, freq.depth[m[k]]); }
  void fechar() {
    for (auto v : m)
      freq.freq[v]++;
    freq.huffman();
  }
};
int main(int argc, char **argv) {
  array<H, 4> hs = {H(8), H(16), H(32), H(64)};
  L poupanca = esparso(hs[0]);
  if (argc == 2 && string(argv[1]) == "indice")
    return 0;
  vector<Meta> meta(N);
  vector<Byte> copia = ler<Byte>("tmp/extensao-copia.bin", N);
  auto extras = ler<uint16_t>("tmp/extensao-bits.bin", M);
  array<vector<Byte>, 4> pad;
  for (U k = 0; k < 4; k++)
    pad[k].resize((N + hs[k].bloco - 1) / hs[k].bloco);
  {
    ifstream orig("data/cnpjs.bin", ios::binary);
    orig.exceptions(ios::badbit | ios::failbit);
    auto c = ler<Byte>("tmp/cnpjs-compacto.bin", 982474392);
    U tail = 28878368 + 12 * N;
    U raiz = ~0u, cepAnterior = ~0u, dia = 0;
    L anterior = 0;
    U bits[4] = {};
    L soma[4] = {};
    for (U i = 0; i < N; i++) {
      Byte v[20];
      orig.read((char *)v, 20);
      U r = (L(v[0]) * 4294967296 + be(v + 1)) / 10000;
      U endereco = be(v + 8) & 0x7ffffff;
      L tel = L(v[12] & 3) * 4294967296 + be(v + 13);
      auto &h = hs[0];
      U fone = tel ? 30 + 7 * ((tel - 1) / 200000000 !=
                               h.b[h.pred + min(10000u, endereco / 10000)])
                   : 1;
      meta[i] = {Byte((r == raiz) + 2 * (endereco == cepAnterior)),
                 Byte(tel && tel == anterior ? fone : 0)};
      raiz = r;
      cepAnterior = endereco;
      anterior = tel;
      U p = 28878368 + 12 * i, x = be(c.data() + p), y = be(c.data() + p + 4),
        pos = tail + 6 * i / 8;
      U grupo = ((x & 2047) |
                 ((((c[pos] + 256 * (pos + 1 < c.size() ? c[pos + 1] : 0)) >>
                    (6 * i % 8)) &
                   63)
                  << 11));
      U a = word(v + 5), s = word(v + 18);
      U comum = h.b[h.grupo + grupo] + h.b[h.cep + (x >> 11)] +
                h.b[h.sit + (a == s ? h.pred - h.sit - 1 : (y >> 2) & 32767)] +
                fone;
      for (U k = 0; k < 4; k++) {
        auto &b = hs[k];
        bits[k] +=
            comum + (i % b.bloco ? b.b[b.delta + ((a - dia) & 65535)] : 16);
        if ((i + 1) % b.bloco == 0 || i + 1 == N) {
          pad[k][i / b.bloco] = (8 - bits[k] % 8) % 8;
          soma[k] += (bits[k] + 7) / 8;
          bits[k] = 0;
        }
      }
      dia = a;
    }
    for (U k = 0; k < 4; k++) {
      auto &h = hs[k];
      if (h.offsets + 4 * pad[k].size() + soma[k] != h.bytes)
        throw runtime_error("controle Huffman");
    }
    cout << "H008 H016 H032 H064 verificados" << endl;
  }
  // Substitui o tamanho observado dos blocos de extensão pelas tabelas fixas.
  auto x = ler<Byte>("tmp/cnpjs-x008.bin", 40000000);
  auto &h0 = hs[0];
  U p = h0.offsets;
  for (int j = 0; j < 11; j++) {
    U n = be(x.data() + p);
    p += 4;
    for (U z = 0; z < n; z++)
      p += word(x.data() + p) + 3;
    if (j != 8)
      p += 260;
  }
  if (be(x.data() + p) != p + 4 * M)
    throw runtime_error("X008");
  L fixo = p - h0.offsets - 2574598 + 12929;
  for (int perfil : {1, 2}) {
    string suf = to_string(perfil);
    auto rep = ler<Byte>("tmp/repeticoes-" + suf, N);
    auto end = ler<uint16_t>("tmp/endereco-bits-" + suf, N + 4);
    L tabela;
    memcpy(&tabela, end.data() + N, 8);
    for (U k = 0; k < 4; k++) {
      auto &h = hs[k];
      U tam = h.bloco;
      Mascara raiz, tel, local;
      L nR = 0, nT = 0, nE = 0;
      for (U i = 0; i < N; i++) {
        if (i % tam == 0)
          continue;
        Byte bit = 1 << (i % 8);
        if ((meta[i].flags & 1) && copia[i]) {
          raiz.m[i / 8] |= bit;
          nR++;
        }
        if (meta[i].telefone) {
          tel.m[i / 8] |= bit;
          nT++;
        }
        if ((meta[i].flags & 2) && rep[i]) {
          local.m[i / 8] |= bit;
          nE++;
        }
      }
      raiz.fechar();
      tel.fechar();
      local.fechar();
      array<L, 8> totais{};
      for (U m = 0; m < 8; m++)
        totais[m] = fixo + h.bytes + tabela + 256 * popcount(m);
      for (U i = 0; i < N; i += tam) {
        int ext = 0, rc = 0, tc = 0, lc = 0, ft = 0;
        for (U j = i; j < min(N, i + tam); j++) {
          U g = j / 8, bit = 1 << (j % 8);
          if (j % 8 == 0) {
            ext += extras[g];
            rc += raiz.custo(g);
            tc += tel.custo(g);
            lc += local.custo(g);
          }
          ext += end[j];
          if (raiz.m[g] & bit)
            rc -= copia[j];
          if (tel.m[g] & bit)
            ft += meta[j].telefone;
          if (local.m[g] & bit)
            lc -= end[j];
        }
        for (U m = 0; m < 8; m++) {
          int e = ext + (m & 1 ? rc : 0) + (m & 2 ? tc : 0) + (m & 4 ? lc : 0);
          totais[m] += (e + 7) / 8;
          if (m & 2)
            totais[m] -= (ft + pad[k][i / tam]) / 8;
        }
      }
      if (perfil == 1 && k == 0 && totais[0] != 1038162465)
        throw runtime_error("controle contextual");
      cout << perfil << " " << tam << " " << nR << " " << nT << " " << nE;
      for (L t : totais)
        cout << " " << t;
      cout << " " << (*min_element(totais.begin(), totais.end()) - poupanca)
           << endl;
    }
  }
}
