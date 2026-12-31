#pragma once
#include <cassert>
using Byte = unsigned char;
#include "huffman.hpp"
// Mesmo vocabulário e escapes do teste "raros". As árvores extras usam
// comprimentos canônicos por símbolo ou pares (id de 24 bits, comprimento).
struct Arvore {
  Codes cod;
  L tabela = 0;
  void preparar(U n) { cod.init(n); }
  void treinar(U s) { cod.c.freq[s]++; }
  void construir(bool densa) {
    cod.build();
    U usados = count_if(cod.c.freq.begin(), cod.c.freq.end(),
                        [](U n) { return n > 0; });
    tabela = densa ? cod.c.freq.size()
                   : min<L>(cod.c.freq.size() + 1, 5 + 4ULL * usados);
  }
};
void testarContextos(const Fonte &f, const vector<U> &counts,
                     const vector<string_view> &textos, const vector<U> &numId,
                     const vector<U> &stream, const vector<U> &phrase,
                     int perfil) {
  vector<U> id(counts.size()), ordem;
  L dict = 4;
  for (U i = 1; i < counts.size(); i++)
    if (counts[i] >= 10) {
      id[i] = ordem.size() + 1;
      ordem.push_back(i);
      dict += 1 + textos[i].size();
    }
  const U alfabeto = 2 * (ordem.size() + 1);
  const vector<string_view> palavras = {
      "SALA", "APT",   "APTO", "BLOCO", "QUADRA", "LOTE", "CASA", "LOJA",
      "CONJ", "ANDAR", "KM",   "LETRA", "BOX",    "EDIF", "COND", "QD"};
  // As chaves contextuais são conhecidas pelo leitor antes de ler o símbolo.
  vector<U> chave(counts.size()), tipo(counts.size());
  for (U i = 1; i < counts.size(); i++) {
    auto v = textos[i];
    auto it = find(palavras.begin(), palavras.end(), v);
    if (it != palavras.end())
      chave[i] = 1 + (it - palavras.begin());
    bool num =
        !v.empty() && v.find_first_not_of("0123456789") == string_view::npos;
    tipo[i] = v == "S/N" ? 1 : num ? 2 : 3;
  }
  for (bool frases : {true, false}) {
    if (perfil && !frases)
      break;
    vector<U> anterior(counts.size());
    for (size_t i = 0; i < stream.size(); i++)
      if (!(stream[i] & 1))
        anterior[stream[i] / 2]++;
    sort(ordem.begin(), ordem.end(), [&](U a, U b) {
      return anterior[a] != anterior[b] ? anterior[a] > anterior[b] : a < b;
    });
    vector<U> rank(counts.size());
    for (U j = 0; j < 64; j++)
      rank[ordem[j]] = j + 1;
    // Uma passagem para contar e outra para dimensionar, com os mesmos blocos.
    struct Config {
      string nome;
      U contextos;
      bool numero;
      vector<Arvore> arvores;
      L tabela = 0;
      int64_t acrescimo = 0;
      U bits = 0;
      Config(string nome, U k, bool num, U n)
          : nome(nome), contextos(k), numero(num),
            arvores(3 + k + (num ? 2 : 0)) {
        for (auto &a : arvores)
          a.preparar(n);
      }
    };
    vector<Config> configs;
    if (!perfil)
      for (U k : {0u, 5u, 16u, 64u})
        configs.emplace_back("anterior", k, false, alfabeto);
    configs.emplace_back("anterior+numero", 64, true, alfabeto);
    Codes bytes;
    bytes.init(257);
    vector<U> escape(counts.size());
    Bits endereco;
    vector<Canon> codigos;
    ofstream tamanhos;
    if (perfil)
      tamanhos.open("tmp/endereco-bits-" + to_string(perfil), ios::binary);
    for (int pass = 0; pass < 2; pass++) {
      size_t p = 0;
      auto emitir = [&](U k, bool ultimo, U lugar, U prev, U classe) {
        U simbolo = 2 * id[k] + ultimo;
        if (!pass && !id[k]) {
          bytes.c.freq[0]++;
          for (unsigned char ch : textos[k])
            bytes.c.freq[1 + ch]++;
        }
        for (auto &cfg : configs) {
          U arv = lugar;
          if (lugar == 2 && cfg.contextos) {
            U ctx = cfg.contextos == 64 ? rank[prev] : chave[prev];
            if (ctx && ctx <= cfg.contextos)
              arv = 2 + ctx;
          } else if (lugar == 1 && cfg.numero && classe > 1)
            arv = 2 + cfg.contextos + classe - 1;
          auto &a = cfg.arvores[arv];
          if (!pass)
            a.treinar(simbolo);
          else
            cfg.bits += a.cod.width(simbolo) + escape[k];
          if (pass && perfil == 3) {
            codigos[arv].write(endereco, simbolo);
            if (!id[k]) {
              for (unsigned char ch : textos[k])
                codigos.back().write(endereco, 1 + ch);
              codigos.back().write(endereco, 0);
            }
          }
        }
      };
      for (U i = 0; i < N; i++) {
        U num = numId[le(f.ids + 4 * i)];
        emitir(num, true, 0, 0, 0);
        if (frases && phrase[i] && id[phrase[i]]) {
          emitir(phrase[i], true, 1, 0, tipo[num]);
          while (!(stream[p++] & 1)) {
          }
        } else {
          U prev = 0;
          for (;;) {
            U w = stream[p++];
            emitir(w / 2, w & 1, prev ? 2 : 1, prev, tipo[num]);
            if (w & 1)
              break;
            prev = w / 2;
          }
        }
        if (perfil && pass) {
          const U bits = configs.back().bits;
          if (bits > 65535)
            throw runtime_error("largura");
          tamanhos.write((const char *)&bits, 2);
          configs.back().bits = 0;
          continue;
        }
        if (pass && (i % 8 == 7 || i + 1 == N))
          for (auto &cfg : configs) {
            int diff = int(cfg.bits) - (unsigned char)f.livres[i / 8];
            cfg.acrescimo += diff > 0 ? (diff + 7) / 8 : diff / 8;
            cfg.bits = 0;
          }
      }
      if (p != stream.size())
        throw runtime_error("ordem");
      if (!pass) {
        bytes.build();
        for (U k = 1; k < counts.size(); k++)
          if (!id[k]) {
            escape[k] = bytes.width(0);
            for (unsigned char ch : textos[k])
              escape[k] += bytes.width(1 + ch);
          }
        for (auto &cfg : configs) {
          cfg.tabela = dict + 257 + 3 * cfg.contextos;
          if (perfil == 3) {
            endereco.bytes.reserve(220000000);
            endereco.put(ordem.size(), 32);
            for (U k = 1; k < id.size(); k++)
              if (id[k]) {
                endereco.put(textos[k].size(), 8);
                for (unsigned char ch : textos[k])
                  endereco.put(ch, 8);
              }
            for (U k = 0; k < 64; k++)
              endereco.put(id[ordem[k]], 24);
          }
          for (U j = 0; j < cfg.arvores.size(); j++) {
            auto &a = cfg.arvores[j];
            a.construir(j < 3);
            cfg.tabela += a.tabela;
            if (perfil == 3) {
              codigos.emplace_back(a.cod.c.freq, a.cod.c.depth);
              auto &lens = codigos.back().lengths;
              bool sparse = a.tabela < lens.size() + 1 && j >= 3;
              if (j >= 3)
                endereco.put(sparse, 8);
              if (sparse)
                endereco.put((a.tabela - 5) / 4, 32);
              for (U k = 0; k < lens.size(); k++) {
                if (sparse && !lens[k])
                  continue;
                if (sparse)
                  endereco.put(k, 24);
                endereco.put(lens[k], 8);
              }
            }
          }
        }
        if (perfil == 3) {
          codigos.emplace_back(bytes.c.freq, bytes.c.depth);
          for (auto d : codigos.back().lengths)
            endereco.put(d, 8);
          if (endereco.bytes.size() != configs.back().tabela)
            throw runtime_error("tabelas");
        }
      }
    }
    if (perfil == 3) {
      endereco.align();
      ofstream arquivo("tmp/endereco-c032.bin", ios::binary);
      arquivo.exceptions(ios::failbit | ios::badbit);
      arquivo.write((char *)endereco.bytes.data(), endereco.bytes.size());
    }
    if (perfil) {
      auto tab = configs.back().tabela;
      tamanhos.write((const char *)&tab, 8);
      tamanhos.close();
      cout << "perfil=" << perfil << " tabela=" << tab << endl;
      return;
    }
    for (auto &cfg : configs) {
      L total = 951824230 - f.tab + cfg.acrescimo + cfg.tabela;
      if (frases && cfg.contextos == 0 && total != 1040372090)
        throw runtime_error("Controle divergente");
      cout << "frases=" << frases << " contextos=" << cfg.contextos
           << " inicio_por_numero=" << cfg.numero << " tabelas=" << cfg.tabela
           << " total=" << total << endl;
    }
  }
}
