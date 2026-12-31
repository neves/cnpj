#include <algorithm>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <sqlite3.h>
#include <string>
#include <unordered_map>
#include <vector>
using namespace std;
using Freq = unordered_map<string, uint32_t>;
void gravar(const Freq &f, string path) {
  ofstream file(path, ios::binary);
  file.exceptions(ios::badbit | ios::failbit);
  for (const auto &[v, n] : f) {
    uint32_t t = v.size();
    file.write((char *)&n, 4);
    file.write((char *)&t, 4);
    file.write(v.data(), t);
  }
}
int main() {
  sqlite3 *db = nullptr;
  sqlite3_stmt *q = nullptr;
  if (sqlite3_open_v2("tmp/json-lab-202612/estabelecimentos.sqlite", &db,
                      SQLITE_OPEN_READONLY, nullptr))
    throw runtime_error("SQLite");
  const char *sql =
      "SELECT numero, complemento FROM estabelecimentos WHERE "
      "typeof(cnpj_basico)='integer' AND cnpj_basico BETWEEN 0 AND 99999999 "
      "AND typeof(cnpj_ordem)='integer' AND cnpj_ordem BETWEEN 0 AND 9999 "
      "ORDER BY cnpj_basico,cnpj_ordem";
  if (sqlite3_prepare_v2(db, sql, -1, &q, nullptr))
    throw runtime_error(sqlite3_errmsg(db));
  Freq numeros, comps;
  comps.reserve(8000000);
  ofstream seq("tmp/complementos.bin", ios::binary);
  seq.exceptions(ios::badbit | ios::failbit);
  auto texto = [&](int i) {
    auto p = sqlite3_column_text(q, i);
    return p ? string((char *)p, sqlite3_column_bytes(q, i)) : "";
  };
  int rc, n = 0;
  while ((rc = sqlite3_step(q)) == SQLITE_ROW) {
    auto a = texto(0), b = texto(1);
    numeros[a]++;
    comps[b]++;
    if (b.size() > 255)
      throw runtime_error("Comprimento");
    seq.put(char(b.size()));
    seq.write(b.data(), b.size());
    if (++n % 10000000 == 0)
      cerr << n << " " << comps.size() << endl;
  }
  if (rc != SQLITE_DONE || n != 74791845)
    throw runtime_error("Leitura incompleta");
  seq.close();
  sqlite3_finalize(q);
  sqlite3_close(db);
  gravar(numeros, "tmp/numero-contagem.bin");
  gravar(comps, "tmp/complemento-contagem.bin");
  cout << n << " " << numeros.size() << " " << comps.size() << endl;
}
