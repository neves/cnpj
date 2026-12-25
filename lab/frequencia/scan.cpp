// Read the physical order of the WITHOUT ROWID histories once. No raw values in
// output.
#include <algorithm>
#include <array>
#include <cstdint>
#include <iostream>
#include <map>
#include <sqlite3.h>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>
using namespace std;
using Mask = uint64_t;
using Count = int64_t;
using Row = vector<string>;

struct Query {
  sqlite3 *db = nullptr;
  sqlite3_stmt *s = nullptr;
  Query(const string &path, const string &sql) {
    if (sqlite3_open_v2(path.c_str(), &db, SQLITE_OPEN_READONLY, nullptr) !=
            SQLITE_OK ||
        sqlite3_prepare_v2(db, sql.c_str(), -1, &s, nullptr) != SQLITE_OK)
      throw runtime_error(sqlite3_errmsg(db));
    sqlite3_exec(db, "PRAGMA cache_size=-32768", nullptr, nullptr, nullptr);
  }
  ~Query() {
    sqlite3_finalize(s);
    sqlite3_close(db);
  }
  bool next() {
    int code = sqlite3_step(s);
    if (code == SQLITE_DONE)
      return false;
    if (code != SQLITE_ROW)
      throw runtime_error(sqlite3_errmsg(db));
    return true;
  }
  int number(int i) const { return sqlite3_column_int(s, i); }
  void read(int i, string &v) const {
    const auto *p = sqlite3_column_text(s, i);
    if (p)
      v.assign(reinterpret_cast<const char *>(p), sqlite3_column_bytes(s, i));
    else
      v.clear();
  }
  string text(int i) const {
    string x;
    read(i, x);
    return x;
  }
};

struct Field {
  string name;
  Mask mask;
  Count filled = 0, lost = 0, replaced = 0, first = 0, delta = 0,
        removedFilled = 0, active = 0;
};
struct Period {
  Count del = 0, add = 0, pairs = 0, unchanged = 0, actDelta = 0,
        actNotBoth = 0;
  Count partnerIn = 0, partnerOut = 0, partnerPairs = 0;
  vector<Field> fields;
};

// Mark each key/field once across the complete transitions. Keep extra orders
// sparse.
struct Seen {
  vector<Mask> primary;
  unordered_map<string, Mask> other;
  Mask &at(const Row &key) {
    if (key.size() == 1 || key[1] == "1") {
      if (primary.empty())
        primary.resize(100000000);
      auto &slot = primary.at(stoul(key[0]));
      if (key.size() == 1)
        return slot;
      // Reserve the high byte for the DV of order 1. Other DVs go in the sparse
      // map.
      Mask dv = stoul(key[2]) + 1;
      if (!slot)
        slot = dv << 56;
      if (slot >> 56 == dv)
        return slot;
    }
    return other[key[0] + "/" + key[1] + "/" + key[2]];
  }
};

const vector<string> streets = {
    "RUA",      "AVENIDA",  "ESTRADA",    "PRACA",      "RODOVIA",
    "TRAVESSA", "QUADRA",   "10A RUA",    "PRAÇA",      "ALAMEDA",
    "FAZENDA",  "SITIO",    "VILA",       "SETOR",      "10A AVENIDA",
    "AREA",     "CONJUNTO", "LOTEAMENTO", "RESIDENCIAL"};

struct Scan {
  string table;
  bool units, partners;
  int keys;
  Seen seen;
  vector<int> partnerCounts;
  Count roots = 0;
  void endPartners(const string &file) {
    Query q(file, "SELECT cnpj_basico FROM socios");
    partnerCounts.resize(100000000);
    while (q.next())
      if (!partnerCounts.at(q.number(0))++)
        roots++;
  }
  vector<Field> prototype;
  int street = -1, secondary = -1, status = -1;
  explicit Scan(string t)
      : table(t), units(t == "estabelecimentos"), partners(t == "socios"),
        keys(units ? 3 : 1) {}
  void fields(Query &q, int start, int n) {
    if (n <= 0 || n + 6 > 56)
      throw runtime_error("Invalid field count");
    if (!prototype.empty()) {
      for (int i = 0; i < n; i++)
        if (prototype.at(i).name != sqlite3_column_name(q.s, start + i))
          throw runtime_error("Unexpected schema");
      return;
    }
    for (int i = 0; i < n; i++) {
      string k = sqlite3_column_name(q.s, start + i);
      if (k == "tipo_logradouro")
        street = i;
      if (k == "cnae_fiscal_secundaria")
        secondary = i;
      if (k == "situacao_cadastral")
        status = i;
      prototype.push_back({k, 1ULL << i});
    }
    auto group = [&](string name, initializer_list<string> names) {
      Mask mask = 0;
      for (auto &k : names) {
        auto it = find_if(prototype.begin(), prototype.end(),
                          [&](const Field &f) { return f.name == k; });
        if (it == prototype.end())
          throw runtime_error(k);
        mask |= it->mask;
      }
      prototype.push_back({name, mask});
    };
    if (units) {
      group("endereco",
            {"tipo_logradouro", "logradouro", "numero", "complemento", "bairro",
             "cep", "uf", "municipio", "nome_cidade_exterior", "pais"});
      group("telefone_principal", {"ddd_1", "telefone_1"});
      group("telefones", {"telefone_principal", "ddd_2", "telefone_2"});
      group("contatos", {"telefones", "correio_eletronico"});
      group("autocomplete", {"nome_fantasia", "contatos", "endereco"});
    }
    prototype.push_back({"qualquer_campo", (1ULL << (n + partners)) - 1});
  }
  void compare(Period &p, const Row &key, Mask old, Mask now, Mask changes,
               int event, bool wasActive, bool isActive, bool complete) {
    if (event == 0)
      p.del++;
    if (event == 1)
      p.add++;
    if (event == 3) {
      p.pairs++;
      if (!changes)
        p.unchanged++;
    }
    p.actDelta += int(isActive) - int(wasActive);
    p.actNotBoth += wasActive && !isActive;
    Mask *history = complete && event == 3 && changes ? &seen.at(key) : nullptr;
    for (size_t j = 0; j < p.fields.size(); j++) {
      Field &f = p.fields[j];
      bool a = (old & f.mask) != 0, b = (now & f.mask) != 0;
      f.delta += int(b) - int(a);
      if (event == 0)
        f.removedFilled += a;
      if (event != 3 || !(changes & f.mask))
        continue;
      if (!a)
        f.filled++;
      else if (!b)
        f.lost++;
      else
        f.replaced++;
      f.active += wasActive && isActive;
      if (history && !(*history & (1ULL << j))) {
        f.first++;
        *history |= 1ULL << j;
      }
    }
  }
  void emit(const Period &p, const string &month) {
    for (const auto &f : p.fields)
      cout << table << ',' << month << ',' << f.name << ',' << p.del << ','
           << p.add << ',' << p.pairs << ',' << p.unchanged << ',' << p.actDelta
           << ',' << p.actNotBoth << ',' << f.filled << ',' << f.lost << ','
           << f.replaced << ',' << f.first << ',' << f.delta << ','
           << f.removedFilled << ',' << f.active << ',' << p.partnerPairs << ','
           << p.partnerIn << ',' << p.partnerOut << '\n';
    cout.flush();
    cerr << table << " " << month << " " << p.pairs << endl;
  }
  void run(const string &file, bool historical, bool snapshot = false) {
    const string source = historical ? table + "_historico" : table;
    // History has mes as its first column. Supply a month for the standalone
    // diff.
    const string label = snapshot ? "final" : "2026-12";
    const string numeric = string(" WHERE cnpj_basico NOT GLOB '*[^0-9]*'") +
        (units ? " AND cnpj_ordem NOT GLOB '*[^0-9]*'" : "");
    string sql = historical
                     ? "SELECT * FROM " + source + numeric + " ORDER BY mes,cnpj_basico"
                     : "SELECT '" + label + "', * FROM " + source + numeric;
    if (!snapshot) {
      if (!historical)
        sql += " ORDER BY cnpj_basico";
      if (units)
        sql += ",cnpj_ordem,cnpj_dv";
      sql += ",mudanca_id,evento";
      if (partners)
        sql = historical ? "SELECT * FROM socios_historico" + numeric + " ORDER BY mes "
                           "DESC,cnpj_basico DESC,mudanca_id DESC,evento DESC"
                         : "SELECT '2026-12', * FROM socios" + numeric + " ORDER BY "
                           "cnpj_basico DESC,mudanca_id DESC,evento DESC";
    }
    Query q(file, sql);
    const int start = keys + 1,
              end = sqlite3_column_count(q.s) - (snapshot ? 0 : 2),
              n = end - start;
    fields(q, start, n);
    Period p;
    string month, period;
    Row key(keys), beforeKey(keys), old(n), now(n);
    int pending = -1;
    Mask oldMask = 0;
    vector<vector<string>> minus(n), plus(n);
    int partnerRoot = -1;
    auto flush = [&]() {
      if (partnerRoot < 0)
        return;
      // Reconstruct root membership backward, using the December snapshot.
      int &count = partnerCounts.at(partnerRoot);
      int after = count;
      count += int(minus[0].size()) - int(plus[0].size());
      if (count < 0 || int(plus[0].size()) > after)
        throw runtime_error("Invalid partner counts");
      if (!count) {
        p.partnerIn++;
        p.partnerPairs--;
        roots--;
      }
      if (!after) {
        p.partnerOut++;
        roots++;
      }
      // A changed tuple can leave every individual multiset unchanged.
      Mask diff = 1ULL << n;
      for (int j = 0; j < n; j++) {
        sort(minus[j].begin(), minus[j].end());
        sort(plus[j].begin(), plus[j].end());
        if (minus[j] != plus[j])
          diff |= 1ULL << j;
        minus[j].clear();
        plus[j].clear();
      }
      // Multisets per root. No inference that two rows represent the same
      // person.
      if (count && after)
        compare(p, Row{to_string(partnerRoot)}, ~0ULL, ~0ULL, diff, 3, false,
                false, true);
      partnerRoot = -1;
    };
    while (q.next()) {
      q.read(0, period);
      if (period != month) {
        if (pending != -1)
          throw runtime_error("Missing after");
        if (!month.empty()) {
          flush();
          emit(p, month);
        }
        month = period;
        p = Period{};
        p.fields = prototype;
        p.partnerPairs = roots;
      }
      const int event = snapshot ? 1 : q.number(end + 1);
      if (partners) {
        int id = q.number(1);
        if (id != partnerRoot) {
          flush();
          partnerRoot = id;
        }
        if (event == 0)
          p.del++;
        else if (event == 1)
          p.add++;
        else
          throw runtime_error("Paired partner");
        for (int j = 0; j < n; j++)
          (event ? plus : minus)[j].push_back(q.text(start + j));
        continue;
      }
      if ((pending != -1) != (event == 3))
        throw runtime_error("Bad pair");
      if (event == 2 || event == 3)
        for (int j = 0; j < keys; j++)
          q.read(1 + j, key[j]);
      if (event == 3 && (beforeKey != key || pending != q.number(end)))
        throw runtime_error("Bad key");
      Mask present = 0, changes = 0;
      Row &row = event == 2 ? old : now;
      for (int j = 0; j < n; j++) {
        const int i = start + j;
        if ((event == 1 || event == 0) && j != status) {
          if (sqlite3_column_bytes(q.s, i) > 0)
            present |= 1ULL << j;
          continue;
        }
        const bool numeric = (j == street || j == secondary) &&
                             sqlite3_column_type(q.s, i) == SQLITE_INTEGER;
        q.read(i, row[j]);
        if (numeric && j == street)
          row[j] = streets.at(stoi(row[j]));
        if (numeric && j == secondary && row[j].size() < 7)
          row[j].insert(0, 7 - row[j].size(), '0');
        if (!row[j].empty())
          present |= 1ULL << j;
        if (event == 3 && row[j] != old[j])
          changes |= 1ULL << j;
      }
      if (event == 2) {
        beforeKey = key;
        pending = q.number(end);
        oldMask = present;
        continue;
      }
      pending = -1;
      const bool active = units && now[status] == "02";
      bool prev =
          event == 0 ? active : (event == 3 && units && old[status] == "02");
      bool complete = !units || (month != "2024-12" && month != "2025-01");
      compare(p, key, event == 0 ? present : (event == 3 ? oldMask : 0),
              event == 0 ? 0 : present, changes, event, prev,
              event != 0 && active, complete);
    }
    if (pending != -1)
      throw runtime_error("Incomplete history");
    flush();
    if (!month.empty())
      emit(p, month);
  }
};

int main(int argc, char **argv) {
  if (argc != 4)
    return 2;
  const string t = argv[1], dir = argv[3];
  Scan scan(t);
  cout << "table,month,field,removed,inserted,paired,equal,active_delta,active_"
          "lost,filled,cleared,replaced,first,delta,removed_filled,active_"
          "changed,partner_pairs,partner_in,partner_out\n";
  if (scan.partners)
    scan.endPartners(dir + "/socios.sqlite");
  else
    scan.run(argv[2], true);
  scan.run(dir + "/diff-" + t + "-2026-11--2026-12.sqlite", false);
  if (scan.partners)
    scan.run(argv[2], true);
  else
    scan.run(dir + "/" + t + ".sqlite", false, true);
}
