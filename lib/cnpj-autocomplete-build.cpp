// g++ -std=c++20 -O3 -fopenmp lib/cnpj-autocomplete-build.cpp -lsqlite3
// -ldeflate -lyyjson -o build-autocomplete
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <libdeflate.h>
#include <map>
#include <memory>
#include <sqlite3.h>
#include <stdexcept>
#include <string>
#include <tuple>
#include <vector>
#include <yyjson.h>
using namespace std;
namespace fs = std::filesystem;
void require(bool ok, string message) {
  if (!ok)
    throw runtime_error(message);
}
struct Cursor {
  sqlite3 *db = nullptr;
  sqlite3_stmt *s = nullptr;
  int root = -1;
  Cursor(fs::path file, string sql) {
    require(sqlite3_open_v2(file.c_str(), &db, SQLITE_OPEN_READONLY, nullptr) ==
                SQLITE_OK,
            "Cannot open " + file.string());
    if (sqlite3_prepare_v2(db, sql.c_str(), -1, &s, nullptr) != SQLITE_OK)
      throw runtime_error(sqlite3_errmsg(db));
  }
  ~Cursor() {
    sqlite3_finalize(s);
    sqlite3_close(db);
  }
  int num(int i) { return sqlite3_column_int(s, i); }
  string str(int i) {
    auto p = sqlite3_column_text(s, i);
    return p ? string((const char *)p, sqlite3_column_bytes(s, i)) : "";
  }
  bool next() {
    int rc = sqlite3_step(s);
    if (rc == SQLITE_DONE) {
      root = 100000000;
      return false;
    }
    if (rc != SQLITE_ROW)
      throw runtime_error(sqlite3_errmsg(db));
    root = num(0);
    require(root >= 0 && root < 100000000, "Invalid root");
    return true;
  }
  bool seek(int id) {
    while (root < id)
      next();
    return root == id;
  }
};

constexpr int shards = 200;
int asset(int root, int order) { return (root + 7919LL * (order - 1)) % 20000; }
int orderOf(const string &id) { return stoi(id.substr(8, 4), nullptr, 36); }
void extract(fs::path src, fs::path tmp) {
  Cursor e(src / "estabelecimentos.sqlite",
           R"(SELECT cnpj_basico,cnpj_ordem,cnpj_dv,
 json_array(CASE WHEN data_inicio_atividade>0 THEN printf('%08d',data_inicio_atividade) END,
 CAST(identificador_matriz_filial AS TEXT),printf('%07d',cnae_fiscal_principal),nullif(nome_fantasia,''),
 nullif(CAST(cep AS TEXT),''),nullif(CAST(numero AS TEXT),''),nullif(complemento,''))
 FROM estabelecimentos WHERE situacao_cadastral='02' ORDER BY cnpj_basico,cnpj_ordem,cnpj_dv)");
  Cursor c(
      src / "empresas.sqlite",
      R"(SELECT cnpj_basico,json_array(razao_social,printf('%02d',porte_empresa),printf('%04d',natureza_juridica)) FROM empresas ORDER BY cnpj_basico)");
  Cursor s(src / "simples.sqlite", "SELECT cnpj_basico,opcao_simples,opcao_mei "
                                   "FROM simples ORDER BY cnpj_basico");
  vector<ofstream> files(shards);
  for (int i = 0; i < shards; i++) {
    files[i].exceptions(ios::badbit | ios::failbit);
    files[i].open(tmp / to_string(i), ios::binary);
  }
  int count = 0, absent = 0;
  while (e.next()) {
    int id = e.root;
    require(c.seek(id), "Missing company");
    bool found = s.seek(id);
    absent += !found;
    char key[32];
    if (sqlite3_column_type(e.s, 1) == SQLITE_INTEGER)
      snprintf(key, sizeof key, "%08d%04d%02d", id, e.num(1), e.num(2));
    else
      snprintf(key, sizeof key, "%08d%s%02d", id, e.str(1).c_str(), e.num(2));
    string k = key;
    require(k.size() == 14 && k.substr(8, 4) != "0000" &&
                k.find_first_not_of("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") ==
                    string::npos,
            "Invalid key");
    auto company = c.str(1), unit = e.str(3);
    company.pop_back();
    unit.pop_back();
    string line = "[\"" + k + "\"," + company.substr(1) + "," + unit.substr(1) +
                  "," +
                  (found ? to_string(s.num(1)) + "," + to_string(s.num(2))
                         : "null,null") +
                  "]";

    files[asset(id, orderOf(k)) / 100] << line << '\n';
    if (++count % 2000000 == 0)
      cerr << count << " active rows\n";
  }
  require(count > 0, "No active records");
  for (auto &f : files)
    f.close();
  cerr << count << " active, " << absent << " missing Simples\n";
}

using Codes = array<map<string, int>, 3>;
constexpr int fields[] = {2, 3, 6}, widths[] = {2, 4, 7},
              limits[] = {4, 128, 2048};
struct Row {
  yyjson_val *a;
  yyjson_val *get(int k) const { return yyjson_arr_get(a, k); }
  string str(int k) const {
    auto v = get(k);
    require(yyjson_is_str(v), "Missing string");
    return {yyjson_get_str(v), yyjson_get_len(v)};
  }
  int flag(int k) const {
    auto v = get(k);
    if (yyjson_is_null(v))
      return 2;
    require(yyjson_is_int(v) && yyjson_get_uint(v) <= 1, "Invalid flag");
    return yyjson_get_int(v);
  }
};
template <class F> void scan(fs::path path, F apply) {
  ifstream in(path);
  require(in.good(), "Missing " + path.string());
  string line;
  while (getline(in, line)) {
    unique_ptr<yyjson_doc, decltype(&yyjson_doc_free)> doc(
        yyjson_read(line.data(), line.size(), 0), yyjson_doc_free);
    require(doc && yyjson_arr_size(yyjson_doc_get_root(doc.get())) == 13,
            "Bad row");
    apply(Row{yyjson_doc_get_root(doc.get())});
  }
  require(in.eof(), "Read failed");
}
uint32_t saveCodes(Codes &codes, fs::path dest) {
  ofstream out;
  out.exceptions(ios::badbit | ios::failbit);
  out.open(dest / "cnpj-autocomplete-codes.ts");
  out << "// Generated by cnpj-autocomplete-build.cpp\n";
  uint32_t hash = 2166136261u;
  for (int k = 0; k < 3; k++) {
    require(!codes[k].empty() && codes[k].size() <= size_t(limits[k]),
            "Dictionary overflow");
    int index = 0, prev = 0;
    out << "export const " << array{"portes", "naturezas", "cnaes"}[k]
        << " = \"";
    for (auto &[s, i] : codes[k]) {
      require(s.size() == size_t(widths[k]) &&
                  s.find_first_not_of("0123456789") == string::npos,
              "Invalid code");
      i = index++;
      for (unsigned char c : s)
        hash = (hash ^ c) * 16777619u;
      if (!k) {
        out << s;
        continue;
      }
      int d = stoi(s) - prev;
      prev += d;
      do {
        char c = 48 + (d & 31) + (d >= 32 ? 32 : 0);
        if (c == '\\')
          out << '\\';
        out << c;
        d >>= 5;
      } while (d);
    }
    hash = (hash ^ 255) * 16777619u;
    out << "\";\n";
  }
  out << "export const dictionary = " << hash << ";\n";
  out.close();
  return hash;
}
struct Record {
  int q, o, date, flags, nature, cnae;
  array<string, 5> values;
  array<unsigned char, 5> lengths;
  auto key() const { return tuple{o != 1, q, o}; }
};
int dateOf(Row r) {
  using namespace chrono;
  if (yyjson_is_null(r.get(4)))
    return 65535;
  string s = r.str(4);
  require(s.size() == 8 && s.find_first_not_of("0123456789") == string::npos,
          "Invalid date");
  int v = stoi(s);
  year_month_day ymd = year{v / 10000} / (v / 100 % 100) / (v % 100);
  auto n = (sys_days{ymd} - sys_days{year{1891} / 10 / 23}).count();
  require(ymd.ok() && n >= 0 && n < 65535, "Date out of range");
  return n;
}
Record convert(Row r, const Codes &codes, int group, int &slot) {
  string id = r.str(0);
  require(id.size() == 14 &&
              id.substr(0, 8).find_first_not_of("0123456789") == string::npos &&
              id.find_first_not_of("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") ==
                  string::npos,
          "Invalid CNPJ");
  for (int u = 12; u <= 13; u++) {
    int sum = 0;
    for (int l = 0; l < u; l++)
      sum += (id[l] - 48) * (2 + (u - 1 - l) % 8);
    require(sum * 10 % 11 % 10 == id[u] - 48, "Invalid DV");
  }
  int root = stoi(id.substr(0, 8)), o = orderOf(id), file = asset(root, o);
  require(o > 0 && file / 100 == group, "Invalid partition");
  slot = file % 100;
  auto unit = r.str(5);
  require(unit == "1" || unit == "2", "Invalid unit");
  Record a{};
  a.q = root / 20000;
  a.o = o;
  a.date = dateOf(r);
  a.flags = codes[0].at(r.str(2)) * 32 + (unit == "2") * 16 + r.flag(11) * 4 +
            r.flag(12);
  a.nature = codes[1].at(r.str(3));
  a.cnae = codes[2].at(r.str(6));
  for (int k = 0; k < 5; k++) {
    int field = k ? k + 6 : 1;
    if (k && yyjson_is_null(r.get(field)))
      continue;
    auto &v = a.values[k];
    v = r.str(field);
    if (!k && v.starts_with(id.substr(0, 2) + "." + id.substr(2, 3) + "." +
                            id.substr(5, 3) + " ")) {
      v.erase(0, 11);
      a.flags |= 128;
    }
    require(v.size() < 255, "String too long");
    a.lengths[k] = v.size() + 1;
  }
  return a;
}
string pad(int v, int n) {
  string s = to_string(v);
  return string(n - s.size(), '0') + s;
}
string encode(vector<Record> &rows, int file, uint32_t hash) {
  sort(rows.begin(), rows.end(),
       [](auto &a, auto &b) { return a.key() < b.key(); });
  int n = rows.size(), main = count_if(rows.begin(), rows.end(),
                                       [](auto &r) { return r.o == 1; });
  require(n < 65536, "Too many rows");
  string b = "C1";
  auto put = [&](uint64_t v, int len) {
    while (len--) {
      b += char(v);
      v >>= 8;
    }
  };
  put(file, 2);
  put(hash, 4);
  put(n, 2);
  put(main, 2);
  b.resize(12 + 625);
  for (int i = 0; i < n; i++) {
    auto &r = rows[i];
    require(!i || r.key() != rows[i - 1].key(), "Duplicate key");
    if (r.o == 1)
      b[12 + r.q / 8] |= 1 << (r.q % 8);
    else
      put((uint64_t(r.q) << 21) + r.o, 5);
  }
  auto start = b.size();
  b.resize(start + 11 * n);
  int last = 0;
  for (int i = 0; i < n; i++) {
    auto &r = rows[i];
    uint16_t d = r.date - last;
    last = r.date;
    int k = 0;
    for (int x : {int(d), d >> 8, r.flags, r.nature, r.cnae, r.cnae >> 8})
      b[start + n * (k++) + i] = char(x);
    for (auto len : r.lengths)
      b[start + n * (k++) + i] = len;
  }
  for (int k = 0; k < 5; k++)
    for (auto &r : rows)
      b += r.values[k];
  return b;
}
void pack(fs::path src, fs::path dest) {
  Codes codes;
  for (int g = 0; g < shards; g++)
    scan(src / to_string(g), [&](Row r) {
      for (int k = 0; k < 3; k++)
        codes[k].try_emplace(r.str(fields[k]), 0);
    });
  auto hash = saveCodes(codes, dest);
  fs::create_directory(dest / "assets");
  // Wrangler consumes _headers at deploy time. Only the binaries are public assets.
  ofstream headers;
  headers.exceptions(ios::badbit | ios::failbit);
  headers.open(dest / "assets" / "_headers");
  headers << "/*\n  Access-Control-Allow-Origin: *\n";
  headers.close();
  atomic<bool> failed = false;
  string error;
  long long total = 0, bytes = 0;
#pragma omp parallel for num_threads(4) schedule(dynamic)                      \
    reduction(+ : total, bytes)
  for (int g = 0; g < shards; g++) {
    if (failed)
      continue;
    try {
      array<vector<Record>, 100> groups;
      scan(src / to_string(g), [&](Row r) {
        int slot;
        auto a = convert(r, codes, g, slot);
        groups[slot].push_back(move(a));
      });
      auto dir = dest / "assets" / pad(g, 3);
      fs::create_directory(dir);
      unique_ptr<libdeflate_compressor, decltype(&libdeflate_free_compressor)>
          enc(libdeflate_alloc_compressor(12), libdeflate_free_compressor);
      require(bool(enc), "Out of memory");
      for (int i = 0; i < 100; i++) {
        auto b = encode(groups[i], 100 * g + i, hash);
        string z(libdeflate_gzip_compress_bound(enc.get(), b.size()), 0);
        auto size = libdeflate_gzip_compress(enc.get(), b.data(), b.size(),
                                             z.data(), z.size());
        require(size && size <= 25 * 1024 * 1024, "Invalid size");
        ofstream out;
        out.exceptions(ios::badbit | ios::failbit);
        out.open(dir / (pad(i, 2) + ".bin"), ios::binary);
        out.write(z.data(), size);
        out.close();
        total += groups[i].size();
        bytes += size;
      }
#pragma omp critical
      cerr << g << " done\n";
    } catch (const exception &e) {
      if (!failed.exchange(true))
        error = e.what();
    }
  }
  require(!failed, error);
  cout << total << " rows " << bytes << " bytes\n";
}
int main(int argc, char **argv) {
  bool staged = argc == 4 && string(argv[1]) == "--staged";
  if (argc != 3 && !staged) {
    cerr << "build-autocomplete [--staged] <source> <new output>\n";
    return 2;
  }
  fs::path src = argv[argc - 2], dest = argv[argc - 1],
           tmp = dest.string() + ".staging";
  try {
    require(!fs::exists(dest) && fs::create_directory(tmp),
            "Destination exists");
    try {
      if (!staged) {
        fs::create_directory(tmp / "rows");
        extract(src, tmp / "rows");
        src = tmp / "rows";
      }
      fs::create_directory(tmp / "output");
      pack(src, tmp / "output");
      fs::rename(tmp / "output", dest);
    } catch (...) {
      fs::remove_all(tmp);
      throw;
    }
    fs::remove_all(tmp);
  } catch (const exception &e) {
    cerr << e.what() << endl;
    return 1;
  }
}
