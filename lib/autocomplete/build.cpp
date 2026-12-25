// g++ -std=c++20 -O3 -fopenmp lib/autocomplete/build.cpp -lsqlite3
// -ldeflate -lyyjson -lpcre2-8 -o build-autocomplete
#define PCRE2_CODE_UNIT_WIDTH 8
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
#include <pcre2.h>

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
bool inactive = false;
// Pares situação/motivo em ordem imutável, compartilhada com o cliente.
constexpr string_view pairs = "011601700111013401120374032103180382031703720380036103150340033803410339033603440350035103490362034203460348035203530347034504630432041504640436048104130414080108710867087308540875080208370809080508150806086608040810080708310803083308080828083408390838081608930811";
int asset(int root, int order) {
  return (root + 7919LL * (order - 1)) % (shards * 100);
}
int orderOf(const string &id) { return stoi(id.substr(8, 4), nullptr, 36); }
void extract(fs::path src, fs::path tmp) {
  Cursor e(src / "estabelecimentos.sqlite",
           string(R"(SELECT cnpj_basico,cnpj_ordem,cnpj_dv,
 json_array(CASE WHEN data_inicio_atividade>0 THEN printf('%08d',data_inicio_atividade) END,
 CAST(identificador_matriz_filial AS TEXT),printf('%07d',cnae_fiscal_principal),nullif(nome_fantasia,''),
 nullif(CAST(cep AS TEXT),''),nullif(CAST(numero AS TEXT),''),nullif(complemento,''),CAST(ddd_1 AS TEXT),CAST(telefone_1 AS TEXT),
 CAST(ddd_2 AS TEXT),CAST(telefone_2 AS TEXT),correio_eletronico),
 printf('%s%02d',situacao_cadastral,motivo_situacao_cadastral),data_situacao_cadastral
 FROM estabelecimentos WHERE situacao_cadastral )") + (inactive ? "IS NOT '02'" : "= '02'") +
 " AND cnpj_basico NOT GLOB '*[^0-9]*' AND cnpj_ordem NOT GLOB '*[^0-9]*' AND cnpj_dv NOT GLOB '*[^0-9]*'"
 " ORDER BY cnpj_basico,cnpj_ordem,cnpj_dv");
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
                k.find_first_not_of("0123456789") ==
                    string::npos,
            "Invalid key");
    auto company = c.str(1), unit = e.str(3);
    company.pop_back();
    unit.pop_back();
    string line = "[\"" + k + "\"," + company.substr(1) + "," + unit.substr(1) +
                  "," +
                  (found ? to_string(s.num(1)) + "," + to_string(s.num(2))
                         : "null,null") +
                  (inactive ? ",\"" + e.str(4) + "\"," +
                    (e.num(5) ? "\"" + e.str(5) + "\"" : "null") : "") + "]";

    files[asset(id, orderOf(k)) / 100] << line << '\n';
    if (++count % 2000000 == 0)
      cerr << count << " rows\n";
  }
  require(count > 0, "No records");
  for (auto &f : files)
    f.close();
  cerr << count << " rows, " << absent << " missing Simples\n";
}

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
    require(doc && yyjson_arr_size(yyjson_doc_get_root(doc.get())) == (inactive ? 20 : 18),
            "Bad row");
    apply(Row{yyjson_doc_get_root(doc.get())});
  }
  require(in.eof(), "Read failed");
}
struct Record {
  int status, changed, q, o, date, flags, nature, cnae, contacts, emailLength;
  array<string, 8> values;
  auto key() const { return tuple{o != 1, q, o}; }
};
int dateOf(Row r, int field = 4) {
  using namespace chrono;
  if (yyjson_is_null(r.get(field)))
    return 65535;
  string s = r.str(field);
  require(s.size() == 8 && s.find_first_not_of("0123456789") == string::npos,
          "Invalid date");
  int v = stoi(s);
  year_month_day ymd = year{v / 10000} / (v / 100 % 100) / (v % 100);
  auto n = (sys_days{ymd} - sys_days{year{1891} / 10 / 23}).count();
  require(ymd.ok() && n >= 0 && n < 65535, "Date out of range");
  return n;
}
string compactSpaces(const string &input) {
  string out;
  bool space = false;
  for (char c : input) {
    if (c == ' ') {
      space = !out.empty();
      continue;
    }
    if (space)
      out += ' ';
    out += c;
    space = false;
  }
  return out;
}
string phone(Row r, int k) {
  if (yyjson_is_null(r.get(k)) || yyjson_is_null(r.get(k + 1)))
    return {};
  auto d = r.str(k), t = r.str(k + 1);
  if (d.size() != 2 || d[0] == '0' || t.size() != 8 || t == "00000000" ||
      (d + t).find_first_not_of("0123456789") != string::npos)
    return {};
  return d + t;
}
// First recognizable address in the free-form source field.
string firstEmail(string v) {
  static const auto pattern = [] {
    int error;
    PCRE2_SIZE pos;
    auto re = pcre2_compile(
        (PCRE2_SPTR) R"((?<![a-z0-9._%+'-])[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@[ \t]*(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?![a-z0-9-]))",
        PCRE2_ZERO_TERMINATED, PCRE2_CASELESS, &error, &pos, nullptr);
    require(re, "Email pattern");
    pcre2_jit_compile(re, PCRE2_JIT_COMPLETE);
    return unique_ptr<pcre2_code, decltype(&pcre2_code_free)>(re,
                                                              pcre2_code_free);
  }();
  thread_local unique_ptr<pcre2_match_data, decltype(&pcre2_match_data_free)>
      match(pcre2_match_data_create_from_pattern(pattern.get(), nullptr),
            pcre2_match_data_free);
  for (auto &c : v)
    if (c >= 'A' && c <= 'Z')
      c += 'a' - 'A';
  auto at = v.find('@');
  if (at != string::npos && at > 0 && v[at - 1] == ' ') {
    auto i = v.find_last_not_of(' ', at - 1);
    if (i != string::npos && at - i > 2)
      v.erase(i + 1, at - i - 1);
  }
  int rc = pcre2_match(pattern.get(), (PCRE2_SPTR)v.data(), v.size(), 0, 0,
                       match.get(), nullptr);
  if (rc == PCRE2_ERROR_NOMATCH)
    return {};
  require(rc > 0, "Email matching failed");
  auto offsets = pcre2_get_ovector_pointer(match.get());
  string email = v.substr(offsets[0], offsets[1] - offsets[0]);
  erase(email, ' ');
  erase(email, '\t');
  return email;
}
Record convert(Row r, int group, int &slot) {
  string id = r.str(0);
  require(id.size() == 14 &&
              id.substr(0, 8).find_first_not_of("0123456789") == string::npos &&
              id.find_first_not_of("0123456789") ==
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
  a.q = root / (shards * 100);
  a.o = o;
  a.date = dateOf(r);
  if (inactive) {
    auto pair = r.str(18);
    size_t pos = 0;
    while (pos < pairs.size() && pairs.substr(pos, 4) != pair) pos += 4;
    require(pos < pairs.size(), "Unknown situation/motive " + pair);
    a.status = pos / 4;
    a.changed = dateOf(r, 19);
  }
  auto number = [&](int field, size_t width) {
    const auto code = r.str(field);
    require(code.size() == width &&
                code.find_first_not_of("0123456789") == string::npos,
            "Invalid numeric code");
    return stoi(code);
  };
  int simples = r.flag(16), mei = r.flag(17);
  require((simples == 2) == (mei == 2), "Unexpected Simples/MEI");
  constexpr array sizes = {0, 1, 3, 5};
  int size = find(sizes.begin(), sizes.end(), number(2, 2)) - sizes.begin();
  int nature = number(3, 4), p = nature / 10;
  int rem = (4 * (p / 100) + 3 * (p / 10 % 10) + 2 * (p % 10)) % 11;
  require(size < 4 && (p < 511 || nature == 8885) &&
              nature % 10 == (rem < 2 ? 0 : 11 - rem),
          "Invalid company codes");
  a.nature = nature == 8885 ? 511 : p;
  a.flags = (simples == 2 ? 4 : 2 * simples + mei) | (size << 3) |
            ((unit == "2") << 5) | ((a.nature >> 8) << 6);
  a.cnae = number(6, 7);
  for (int k = 0; k < 5; k++) {
    int field = k ? k + 6 : 1;
    if (k && yyjson_is_null(r.get(field)))
      continue;
    auto &v = a.values[k];
    v = r.str(field);
    if (field == 8) {
      v.erase(0, v.find_first_not_of(' '));
      if (inactive && (v.size() > 8 || v.find_first_not_of("0123456789") != string::npos)) v.clear();
      require(v.size() <= 8 &&
                  v.find_first_not_of("0123456789") == string::npos,
              "Invalid CEP");
      if (v.find_first_not_of('0') == string::npos) {
        v.clear();
        continue;
      }
      v.insert(0, 8 - v.size(), '0');
    }
    if (!k && v.starts_with(id.substr(0, 2) + "." + id.substr(2, 3) + "." +
                            id.substr(5, 3) + " ")) {
      v.erase(0, 11);
      a.flags |= 128;
    }
    if (k == 0 || k == 1 || k == 4)
      v = compactSpaces(v);
    require(v.size() <= 255, "String too long");
  }
  auto &email = a.values[5];
  if (!yyjson_is_null(r.get(15)))
    email = firstEmail(r.str(15));
  // IDs are immutable for C5. Unknown domains stay in the string.
  static constexpr string_view domains[] = {
      "gmail.com",           "hotmail.com",   "yahoo.com.br", "outlook.com",
      "terra.com.br",        "uol.com.br",    "icloud.com",   "bol.com.br",
      "contabilizei.com.br", "maismei.com.br"};
  if (!email.empty()) {
    auto at = email.find('@');
    auto domain = string_view(email).substr(at + 1);
    auto it = find(begin(domains), end(domains), domain);
    if (it == end(domains))
      a.emailLength = 64;
    else {
      a.contacts = it - begin(domains);
      email.resize(at);
    }
    if (inactive && email.size() >= 64) { email.clear(); a.contacts = a.emailLength = 0; }
    require(email.size() < 64, "Email too long");
    a.emailLength += email.size();
  }
  a.values[6] = phone(r, 11);
  a.values[7] = phone(r, 13);
  if (a.values[6] == a.values[7])
    a.values[7].clear();
  if (!a.values[2].empty())
    a.contacts |= 32;
  if (!a.values[6].empty())
    a.contacts |= 64;
  if (!a.values[7].empty())
    a.contacts |= 128;
  return a;
}
string pad(int v, int n) {
  string s = to_string(v);
  return string(n - s.size(), '0') + s;
}
string encode(vector<Record> &rows, int file) {
  sort(rows.begin(), rows.end(),
       [](auto &a, auto &b) { return a.key() < b.key(); });
  int n = rows.size(), main = count_if(rows.begin(), rows.end(),
                                       [](auto &r) { return r.o == 1; });
  require(n < 65536, "Too many rows");
  string b = inactive ? "C6" : "C5";
  auto put = [&](uint64_t v, int len) {
    while (len--) {
      b += char(v);
      v >>= 8;
    }
  };
  put(file, 2);

  put(n, 2);
  put(main, 2);
  b.resize(8 + 625);
  for (int i = 0; i < n; i++) {
    auto &r = rows[i];
    require(!i || r.key() != rows[i - 1].key(), "Duplicate key");
    if (r.o == 1)
      b[8 + r.q / 8] |= 1 << (r.q % 8);
    else
      put((uint64_t(r.q) << 21) + r.o, 5);
  }
  auto start = b.size();
  b.resize(start + (inactive ? 16 : 13) * n);
  int last = 0;
  for (int i = 0; i < n; i++) {
    auto &r = rows[i];
    uint16_t d = r.date - last;
    last = r.date;
    int k = 0;
    auto &v = r.values;
    for (int x :
         {int(d), d >> 8, r.flags, r.nature, r.cnae, r.cnae >> 8, r.cnae >> 16,
          int(v[0].size()), int(v[1].size()), int(v[3].size()),
          int(v[4].size()), r.emailLength, r.contacts})
      b[start + n * (k++) + i] = char(x);
    if (inactive) {
      b[start + n * 13 + i] = char(r.status);
      b[start + n * 14 + i] = char(r.changed);
      b[start + n * 15 + i] = char(r.changed >> 8);
    }
  }
  for (int k = 0; k < 8; k++)
    for (auto &r : rows)
      b += r.values[k];
  return b;
}
void pack(fs::path src, fs::path dest) {
  fs::create_directory(dest / "assets");
  // Wrangler consumes _headers at deploy time.
  ofstream headers;
  headers.exceptions(ios::badbit | ios::failbit);
  headers.open(dest / "assets" / "_headers");
  headers << "/*\n  Access-Control-Allow-Origin: *\n  Access-Control-Expose-Headers: CF-Cache-Status\n";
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
        if (r.str(0).find_first_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz") != string::npos) return;
        int slot;
        auto a = convert(r, g, slot);
        groups[slot].push_back(move(a));
      });
      auto dir = dest / "assets" / pad(g, 3);
      fs::create_directory(dir);
      unique_ptr<libdeflate_compressor, decltype(&libdeflate_free_compressor)>
          enc(libdeflate_alloc_compressor(12), libdeflate_free_compressor);
      require(bool(enc), "Out of memory");
      for (int i = 0; i < 100; i++) {
        auto b = encode(groups[i], 100 * g + i);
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
  if (argc >= 2 && string(argv[1]) == "--inativos") { inactive = true; --argc; ++argv; }
  bool staged = argc == 4 && string(argv[1]) == "--staged";
  if (argc != 3 && !staged) {
    cerr << "build-autocomplete [--inativos] [--staged] <source> <new output>\n";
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
