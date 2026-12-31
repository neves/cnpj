// Dimensiona extensões de H008 sem modificar os arquivos originais.
#include "frequencias.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <queue>
#include <sqlite3.h>
#include <string>
#include <unordered_map>
#include <vector>
struct Fonte {
  sqlite3 *db = nullptr;
  sqlite3_stmt *q = nullptr;
  int raiz = -1;
  Fonte(string nome, string campos, bool est = false) {
    string path = "tmp/json-lab-202612/" + nome + ".sqlite";
    if (sqlite3_open_v2(path.c_str(), &db, SQLITE_OPEN_READONLY, nullptr))
      throw runtime_error(path);
    string sql = "SELECT cnpj_basico," + campos + " FROM " + nome +
                 " WHERE typeof(cnpj_basico)='integer' AND cnpj_basico BETWEEN "
                 "0 AND 99999999";
    if (est)
      sql +=
          " AND typeof(cnpj_ordem)='integer' AND cnpj_ordem BETWEEN 0 AND 9999";
    sql += " ORDER BY cnpj_basico";
    if (est)
      sql += ",cnpj_ordem";
    if (sqlite3_prepare_v2(db, sql.c_str(), -1, &q, nullptr))
      throw runtime_error(sqlite3_errmsg(db));
  }
  bool next() {
    int r = sqlite3_step(q);
    if (r == SQLITE_DONE) {
      raiz = 100000000;
      return false;
    }
    if (r != SQLITE_ROW)
      throw runtime_error(sqlite3_errmsg(db));
    raiz = sqlite3_column_int(q, 0);
    return true;
  }
  bool seek(int r) {
    while (raiz < r)
      next();
    return raiz == r;
  }
  string val(int i) {
    auto p = sqlite3_column_text(q, i);
    return p ? string((const char *)p, sqlite3_column_bytes(q, i)) : "";
  }
  ~Fonte() {
    sqlite3_finalize(q);
    sqlite3_close(db);
  }
};
constexpr int K = 9;
using Linha = array<U, K>;
Campo f[K];
const char *nomes[K] = {"motivo",        "qualificacao",  "especial",
                        "data_especial", "opcao_simples", "exclusao_simples",
                        "opcao_mei",     "exclusao_mei",  "numero"};
int main() {
  Fonte est("estabelecimentos",
            "cnpj_ordem,motivo_situacao_cadastral,situacao_especial,data_"
            "situacao_especial,ddd_2,telefone_2,numero",
            true);
  Fonte emp("empresas", "qualificacao_responsavel"),
      sim("simples", "data_opcao_simples,data_exclusao_simples,data_opcao_mei,"
                     "data_exclusao_mei");
  ifstream original("data/cnpjs.bin", ios::binary);
  ofstream out("tmp/h008-simbolos.bin", ios::binary);
  out.exceptions(ios::failbit | ios::badbit);
  U n = 0;
  L telefones = 0;
  // Para telefone usa dicionários separados para prefixos e sufixos.
  Campo pref, suf;
  while (est.next()) {
    unsigned char b[20];
    if (!original.read((char *)b, 20))
      throw runtime_error("origem");
    L k = 0;
    for (int j = 0; j < 5; j++)
      k = k * 256 + b[j];
    if (k != L(est.raiz) * 10000 + sqlite3_column_int(est.q, 1))
      throw runtime_error("ordem");
    Linha l;
    l[0] = f[0].add(est.val(2));
    l[1] = f[1].add(emp.seek(est.raiz) ? emp.val(1) : "");
    l[2] = f[2].add(est.val(3));
    l[3] = f[3].add(est.val(4));
    bool tem = sim.seek(est.raiz);
    for (int j = 0; j < 4; j++)
      l[4 + j] = f[4 + j].add(tem ? sim.val(j + 1) : "0");
    l[8] = f[8].add(est.val(7));
    string d = est.val(5), t = est.val(6);
    if (!t.empty() && t != "0")
      telefones++;
    // Separador implícito pelo tamanho do DDD. Sufixo de até 4 caracteres.
    size_t cut = t.size() > 4 ? t.size() - 4 : 0;
    if (d.size() > 255)
      throw runtime_error("DDD longo");
    U a = pref.add(string(1, char(d.size())) + d + t.substr(0, cut)),
      z = suf.add(t.substr(cut));
    out.write((char *)l.data(), sizeof(l));
    out.write((char *)&a, 4);
    out.write((char *)&z, 4);
    if (++n % 10000000 == 0)
      fprintf(stderr, "%u\n", n);
  }
  out.close();
  ofstream dict("tmp/h008-valores.bin", ios::binary);
  dict.exceptions(ios::badbit | ios::failbit);
  auto salvar = [&](const Campo &c) {
    U n = c.ids.size();
    vector<const string *> valores(n);
    for (auto &[v, id] : c.ids)
      valores[id] = &v;
    dict.write((char *)&n, 4);
    for (auto v : valores) {
      U tam = v->size();
      dict.write((char *)&tam, 4);
      dict.write(v->data(), tam);
    }
  };
  for (auto &c : f)
    salvar(c);
  salvar(pref);
  salvar(suf);
  dict.close();
  if (n != 74791845 || original.peek() != EOF)
    throw runtime_error("quantidade");
  fprintf(stderr, "n=%u telefones=%lu\n", n, telefones);
  for (auto &c : f) {
    c.huffman();
  }
  pref.huffman();
  suf.huffman();
  constexpr int M = K + 1;
  L totais[M] = {}, comb[1 << M] = {};
  ifstream in("tmp/h008-simbolos.bin", ios::binary),
      pad("tmp/h008-folgas.bin", ios::binary);
  for (U i = 0; i < n; i += 8) {
    U bits[M] = {};
    for (U j = i; j < min(i + 8, n); j++) {
      Linha l;
      U a, z;
      in.read((char *)l.data(), sizeof(l));
      in.read((char *)&a, 4);
      in.read((char *)&z, 4);
      if (!in)
        throw runtime_error("simbolos");
      for (int h = 0; h < K; h++)
        bits[h] += f[h].depth[l[h]];
      bits[K] += pref.depth[a] + suf.depth[z];
    }
    int sobra = pad.get();
    if (sobra < 0 || sobra > 7)
      throw runtime_error("folgas");
    for (int j = 0; j < M; j++)
      totais[j] += (bits[j] + 7 - sobra) / 8;
    // Cenários: todos, sem número, sem telefone, oito cadastrais, pares e
    // datas.
    for (int mask : {1023, 767, 511, 255, 3, 12, 240, 768, 252, 15, 1008, 1011,
                     1009, 1000, 992, 960, 896}) {
      U soma = 0;
      for (int j = 0; j < M; j++)
        if (mask >> j & 1)
          soma += bits[j];
      comb[mask] += (soma + 7 - sobra) / 8;
    }
  }
  L tab[M];
  for (int j = 0; j < K; j++) {
    tab[j] = f[j].bytes;
    printf("%s %lu %lu %lu %lu\n", nomes[j], f[j].ids.size(), f[j].presentes,
           tab[j], totais[j] + tab[j]);
  }
  tab[K] = pref.bytes + suf.bytes;
  printf("telefone %lu %lu %lu %lu\n", pref.ids.size() + suf.ids.size(),
         telefones, tab[K], totais[K] + tab[K]);
  for (int mask = 1; mask < 1024; mask++)
    if (comb[mask]) {
      for (int j = 0; j < M; j++)
        if (mask >> j & 1)
          comb[mask] += tab[j];
      printf("mask %d %lu\n", mask, comb[mask] + 702315918);
    }
}
