#include <algorithm>
#include <array>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <libdeflate.h>
#include <omp.h>
#include <stdexcept>
#include <string>
#include <vector>

using namespace std;
namespace fs = std::filesystem;
unsigned packs = 24, pageSize = 8192, perPack = 200000000 / pageSize;
unsigned pageCount = packs * perPack;
uint64_t readLE(const char *p, unsigned n) {
  uint64_t v = 0;
  for (unsigned i = 0; i < n; ++i)
    v |= uint64_t(uint8_t(p[i])) << (8 * i);
  return v;
}
void put(string &s, uint64_t v, unsigned n) {
  for (unsigned i = 0; i < n; ++i)
    s += char(v >> (8 * i));
}
uint32_t pageFor(uint64_t key) {
  // The browser can compute the same 32-bit mix using Math.imul.
  uint32_t h = uint32_t(key >> 21) * 0x9e3779b1u ^ uint32_t(key & 0x1fffff);
  h ^= h >> 16;
  h *= 0x7feb352du;
  h ^= h >> 15;
  h *= 0x846ca68bu;
  return (h ^ (h >> 16)) % pageCount;
}
bool numericWireOrder(uint64_t order) {
  for (; order; order /= 36)
    if (order % 36 > 9)
      return false;
  return true;
}
void require(bool ok) {
  if (!ok)
    throw runtime_error("Partição ou staging inválido");
}

int main(int argc, char **argv) {
  if (argc != 4 && argc != 6)
    return 2;
  if (argc == 6) {
    packs = stoul(argv[4]);
    pageSize = stoul(argv[5]);
    if (!packs || packs > 128 || pageSize < 4096 || pageSize >= 10000)
      return 2;
    perPack = 200000000 / pageSize;
    pageCount = packs * perPack;
  }
  string month = argv[1];
  fs::path stage = argv[2];
  require(fs::create_directory(stage));
  ofstream csv(argv[3]);
  csv.exceptions(ios::failbit | ios::badbit);
  vector<ofstream> out(packs);
  vector<vector<char>> writeBuffers(packs, vector<char>(1 << 20));
  for (unsigned p = 0; p < packs; ++p) {
    out[p].exceptions(ios::failbit | ios::badbit);
    out[p].rdbuf()->pubsetbuf(writeBuffers[p].data(), writeBuffers[p].size());
    out[p].open(stage / to_string(p), ios::binary);
  }
  auto *decoder = libdeflate_alloc_decompressor();
  string raw(2 * 1024 * 1024, '\0');
  uint64_t records = 0;
  for (unsigned f = 0; f < 20000; ++f) {
    auto id = to_string(100000 + f).substr(1);
    for (unsigned base = 0; base < 2; ++base) {
      auto path = "data/exports/" + string(base ? "inativos-" : "ativos-") +
                  month + "/assets/" + id.substr(0, 3) + "/" + id.substr(3) +
                  ".bin";
      ifstream in(path, ios::binary);
      require(bool(in));
      in.seekg(0, ios::end);
      auto length = in.tellg();
      require(length > 0);
      string gz(length, '\0');
      in.seekg(0);
      require(bool(in.read(gz.data(), gz.size())));
      size_t size = 0;
      require(libdeflate_gzip_decompress(decoder, gz.data(), gz.size(),
                                         raw.data(), raw.size(),
                                         &size) == LIBDEFLATE_SUCCESS);
      const char *b = raw.data();
      require(size >= 633 && b[0] == 'C' && b[1] == char('5' + base) &&
              readLE(b + 2, 2) == f);
      unsigned n = readLE(b + 4, 2), main = readLE(b + 6, 2),
               columns = base ? 16 : 13;
      require(main <= n);
      unsigned start = 633 + 5 * (n - main);
      size_t text = start + n * columns;
      require(text <= size);
      vector<uint64_t> keys;
      for (unsigned q = 0; q < 5000; ++q)
        if (uint8_t(b[8 + q / 8]) & (1 << (q % 8)))
          keys.push_back((uint64_t(q) * 20000 + f) << 21 | 1);
      require(keys.size() == main);
      for (unsigned i = main; i < n; ++i) {
        uint64_t k = readLE(b + 633 + 5 * (i - main), 5), o = k & 0x1fffff;
        require(o > 1);
        unsigned root =
            (k >> 21) * 20000 + (f + 20000 - (7919 * (o - 1)) % 20000) % 20000;
        keys.push_back(uint64_t(root) << 21 | o);
      }
      auto col = [&](unsigned k, unsigned i) {
        return uint8_t(b[start + k * n + i]);
      };
      vector<string> rows(n);
      unsigned date = 0;
      for (unsigned i = 0; i < n; ++i) {
        date = (date + col(0, i) + 256 * col(1, i)) & 65535;
        put(rows[i], keys[i], 6);
        put(rows[i], base, 1);
        put(rows[i], date, 2);
        for (unsigned j = 2; j < columns; ++j)
          put(rows[i], col(j, i), 1);
      }
      for (unsigned field = 0; field < 8; ++field)
        for (unsigned i = 0; i < n; ++i) {
          unsigned flags = col(12, i);
          unsigned len = field == 0   ? col(7, i)
                         : field == 1 ? col(8, i)
                         : field == 2 ? (flags & 32 ? 8 : 0)
                         : field == 3 ? col(9, i)
                         : field == 4 ? col(10, i)
                         : field == 5 ? (col(11, i) & 63)
                         : field == 6 ? (flags & 64 ? 10 : 0)
                                      : (flags & 128 ? 10 : 0);
          require(text + len <= size);
          rows[i].append(b + text, len);
          text += len;
        }
      require(text == size);
      records += n;
      for (unsigned i = 0; i < n; ++i) {
        if (!numericWireOrder(keys[i] & 0x1fffff)) {
          --records;
          continue;
        }
        unsigned page = pageFor(keys[i]);
        string header;
        put(header, page / packs, 2);
        put(header, rows[i].size(), 2);
        auto &file = out[page % packs];
        file.write(header.data(), header.size())
            .write(rows[i].data(), rows[i].size());
      }
    }
  }
  for (auto &file : out)
    file.close();
  require(records == 74791845);
  cerr << records << " registros distribuídos\n";
  libdeflate_free_decompressor(decoder);
  vector<libdeflate_compressor *> encoders(omp_get_max_threads());
  for (auto &encoder : encoders)
    encoder = libdeflate_alloc_compressor(6);
  csv << "pacote,pagina,registros,bytes,folga,colunar\n";
  for (unsigned p = 0; p < packs; ++p) {
    vector<char> readBuffer(1 << 20);
    ifstream in;
    in.rdbuf()->pubsetbuf(readBuffer.data(), readBuffer.size());
    in.open(stage / to_string(p), ios::binary);
    vector<vector<string>> pages(perPack);
    char header[4];
    while (in.read(header, 4)) {
      unsigned page = readLE(header, 2), len = readLE(header + 2, 2);
      require(page < perPack && len >= 20);
      string row(len, '\0');
      require(bool(in.read(row.data(), len)));
      pages[page].push_back(move(row));
    }
    require(in.eof() && in.gcount() == 0);
    vector<size_t> rowSizes(perPack), columnSizes(perPack);
#pragma omp parallel for schedule(dynamic, 64)
    for (unsigned i = 0; i < perPack; ++i) {
      auto &rows = pages[i];
      sort(rows.begin(), rows.end(), [](const auto &a, const auto &b) {
        return readLE(a.data(), 6) < readLE(b.data(), 6);
      });
      string body;
      put(body, rows.size(), 2);
      for (auto &r : rows)
        body += r;
      auto *encoder = encoders[omp_get_thread_num()];
      auto compressed = [&](const string &data) {
        string gz(libdeflate_gzip_compress_bound(encoder, data.size()), '\0');
        return libdeflate_gzip_compress(encoder, data.data(), data.size(),
                                        gz.data(), gz.size());
      };
      rowSizes[i] = compressed(body);
      // Transpose the fixed fields, keeping the variable strings per record.
      // Store date deltas in sorted-key order and omit inactive-only columns
      // for active rows, as in the original format.
      body.clear();
      put(body, rows.size(), 2);
      unsigned previousDate = 0;
      for (auto &r : rows) {
        unsigned date = readLE(r.data() + 7, 2);
        r[7] = char(date - previousDate);
        r[8] = char(((date - previousDate) & 65535) >> 8);
        previousDate = date;
      }
      for (unsigned field = 0; field < 23; ++field)
        for (const auto &r : rows)
          if (field < 20 || r[6])
            body += r[field];
      for (const auto &r : rows)
        body.append(r, r[6] ? 23 : 20, string::npos);
      columnSizes[i] = compressed(body);
    }
    for (unsigned i = 0; i < perPack; ++i) {
      require(rowSizes[i] && columnSizes[i]);
      csv << p << ',' << i << ',' << pages[i].size() << ',' << rowSizes[i]
          << ',' << (int(pageSize) - int(rowSizes[i])) << ',' << columnSizes[i]
          << '\n';
    }
    fs::remove(stage / to_string(p));
    cerr << "Pacote " << p + 1 << '/' << packs << '\n';
  }
  for (auto *encoder : encoders)
    libdeflate_free_compressor(encoder);
  fs::remove(stage);
}
