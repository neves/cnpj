// Monthly name changes by SIMEI status. Only aggregate results leave the
// process.
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <iostream>
#include <map>
#include <sqlite3.h>
#include <string>
#include <string_view>
#include <vector>
using namespace std;
using Byte = unsigned char;
struct Query {
  sqlite3 *db;
  sqlite3_stmt *s;
  Query(string path, string sql) {
    if (sqlite3_open_v2(path.c_str(), &db, SQLITE_OPEN_READONLY, nullptr) !=
            SQLITE_OK ||
        sqlite3_prepare_v2(db, sql.c_str(), -1, &s, nullptr) != SQLITE_OK)
      throw runtime_error(sqlite3_errmsg(db));
  }
  ~Query() {
    sqlite3_finalize(s);
    sqlite3_close(db);
  }
  bool next() {
    int rc = sqlite3_step(s);
    if (rc == SQLITE_ROW)
      return true;
    if (rc != SQLITE_DONE)
      throw runtime_error(sqlite3_errmsg(db));
    return false;
  }
  int num(int i) { return sqlite3_column_int(s, i); }
  string str(int i) {
    auto p = sqlite3_column_text(s, i);
    return p ? string((const char *)p, sqlite3_column_bytes(s, i)) : "";
  }
  Byte regime(int i) {
    int m = num(i);
    assert(m == 0 || m == 1);
    return m ? 2 : (num(i + 1) || num(i + 2) ? 4 : 0);
  }
};
struct Update {
  int id;
  Byte before, after, kind, nature;
};
struct Month {
  vector<Update> sim, emp;
};
map<string, Month> months;
vector<Byte> state(100000000);
void initialize(const string &dir) {
  Query e(dir + "/empresas.sqlite", "SELECT cnpj_basico FROM empresas WHERE cnpj_basico NOT GLOB '*[^0-9]*'");
  while (e.next())
    state.at(e.num(0)) = 1;
  Query s(dir + "/simples.sqlite",
          "SELECT cnpj_basico,opcao_mei,data_opcao_mei,data_exclusao_mei FROM "
          "simples WHERE cnpj_basico NOT GLOB '*[^0-9]*'");
  while (s.next())
    state.at(s.num(0)) |= s.regime(1);
}
bool oldStyle(string_view x) {
  return x.size() > 12 && x[x.size() - 12] == ' ' &&
         x.substr(x.size() - 11).find_first_not_of("0123456789") ==
             string_view::npos;
}
Byte classify(int id, string_view a, string_view b) {
  char root[32];
  snprintf(root, sizeof(root), "%02d.%03d.%03d ", id / 1000000,
           (id / 1000) % 1000, id % 1000);
  bool dest = b.substr(0, 11) == root;
  if (oldStyle(a)) {
    if (!dest)
      return 3;
    return a.substr(0, a.size() - 12) == b.substr(11) ? 1 : 2;
  }
  if (a.substr(0, 11) == root)
    return dest ? 4 : 5;
  return dest ? 6 : 7;
}
void load(string path, bool hist, bool sim) {
  string t = sim ? "simples" : "empresas";
  string fields = sim ? "opcao_mei,data_opcao_mei,data_exclusao_mei"
                      : "razao_social,natureza_juridica";
  string sql = string("SELECT ") + (hist ? "mes" : "'2026-12'") +
               ",cnpj_basico,evento,mudanca_id," + fields + " FROM " + t +
               (hist ? "_historico" : "") + " WHERE cnpj_basico NOT GLOB '*[^0-9]*' " +
               (hist ? "ORDER BY mes," : "ORDER BY ") +
               "cnpj_basico,mudanca_id,evento";
  Query q(path, sql);
  string month;
  vector<Update> *out = nullptr;
  while (q.next()) {
    auto m = q.str(0);
    if (m != month) {
      month = m;
      out = sim ? &months[m].sim : &months[m].emp;
    }
    int id = q.num(1), ev = q.num(2), mid = q.num(3);
    assert(ev >= 0 && ev <= 2);
    Byte status = sim ? q.regime(4) : 1;
    Update u{id, Byte(ev == 1 ? 0 : status), Byte(ev == 0 ? 0 : status), 0, 0};
    if (ev == 2) {
      string old = sim ? "" : q.str(4);
      int n = q.num(5);
      if (!q.next() || q.num(1) != id || q.num(2) != 3 || q.num(3) != mid ||
          q.str(0) != m)
        throw runtime_error("Unpaired diff");
      if (sim)
        u.after = q.regime(4);
      else if (string now = q.str(4); old != now) {
        u.kind = classify(id, old, now);
        u.nature = n == q.num(5) ? 0 : (n == 2135 && q.num(5) == 2062 ? 2 : 1);
      }
    }
    if (u.before != u.after || u.kind) {
      if (!out->empty() && out->back().id >= id)
        throw runtime_error("Repeated key");
      out->push_back(u);
    }
  }
  cerr << t << " through " << month << endl;
}
struct Stats {
  long long eligible = 0, kind[8] = {}, nature = 0, toLtda = 0;
};
const char *groups[] = {"sem_indicio", "mei", "ex_mei"};
void measure() {
  long long stock[3] = {};
  for (auto s : state)
    if (s & 1)
      stock[s >> 1]++;
  cout << "mes,antes,depois,comparaveis,alteracoes,mesmo_nome_novo_formato,"
          "novo_formato_com_diferenca,sufixo_para_outro,raiz_mantida,raiz_"
          "removida,raiz_adicionada_sem_sufixo,outros,troca_natureza,"
          "individual_para_limitada\n";
  for (auto it = months.rbegin(); it != months.rend(); ++it) {
    auto &sim = it->second.sim;
    auto &emp = it->second.emp;
    Stats stats[3][3];
    for (int j = 0; j < 3; j++)
      stats[j][j].eligible = stock[j];
    size_t i = 0, k = 0;
    while (i < sim.size() || k < emp.size()) {
      int id = min(i < sim.size() ? sim[i].id : 100000000,
                   k < emp.size() ? emp[k].id : 100000000);
      Byte &earlier = state.at(id);
      Byte later = earlier;
      Update e{};
      if (i < sim.size() && sim[i].id == id) {
        auto &s = sim[i++];
        if ((later & 6) != s.after)
          throw runtime_error("SIMEI history does not match");
        earlier = (earlier & 1) | s.before;
      }
      if (k < emp.size() && emp[k].id == id) {
        e = emp[k++];
        if ((later & 1) != e.after)
          throw runtime_error("Company history does not match");
        earlier = (earlier & 6) | e.before;
      }
      int a = earlier >> 1, b = later >> 1;
      if (later & 1) {
        stock[b]--;
        stats[b][b].eligible--;
      }
      if (earlier & 1)
        stock[a]++;
      if ((earlier & later) & 1) {
        auto &r = stats[a][b];
        r.eligible++;
        r.kind[e.kind]++;
        r.nature += e.nature > 0;
        r.toLtda += e.nature == 2;
      }
    }
    for (int a = 0; a < 3; a++)
      for (int b = 0; b < 3; b++) {
        auto &r = stats[a][b];
        long long total = 0;
        for (int j = 1; j <= 7; j++)
          total += r.kind[j];
        cout << it->first << ',' << groups[a] << ',' << groups[b] << ','
             << r.eligible << ',' << total;
        for (int j = 1; j <= 7; j++)
          cout << ',' << r.kind[j];
        cout << ',' << r.nature << ',' << r.toLtda << '\n';
      }
  }
}
int main(int argc, char **argv) {
  if (argc != 3)
    return 2;
  string dir = argv[1], hist = argv[2];
  initialize(dir);
  for (string t : {"empresas", "simples"}) {
    load(hist + "/" + t + "_historico.sqlite", true, t == "simples WHERE cnpj_basico NOT GLOB '*[^0-9]*'");
    load(dir + "/diff-" + t + "-2026-11--2026-12.sqlite", false,
         t == "simples WHERE cnpj_basico NOT GLOB '*[^0-9]*'");
  }
  measure();
}
