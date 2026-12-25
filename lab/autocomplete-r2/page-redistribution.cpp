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
constexpr unsigned packs = 32, groups = 16, bytesPerPack = 250000000;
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
uint32_t mix(uint32_t h) {
  h ^= h >> 16;
  h *= 0x7feb352du;
  h ^= h >> 15;
  h *= 0x846ca68bu;
  return h ^ (h >> 16);
}
uint32_t keyHash(uint64_t key) {
  return mix(uint32_t(key >> 21) * 0x9e3779b1u ^ uint32_t(key & 0x1fffff));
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

void buildStage(const string &month, const fs::path &stage) {
  require(fs::create_directory(stage));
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
        unsigned pack = keyHash(keys[i]) % packs;
        string header;
        put(header, rows[i].size(), 2);
        auto &file = out[pack];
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
  ofstream(stage / "complete") << month << '\n';
}

size_t compressedPage(vector<const string *> &rows,
                      libdeflate_compressor *encoder) {
  sort(rows.begin(), rows.end(), [](auto a, auto b) {
    return readLE(a->data(), 6) < readLE(b->data(), 6);
  });
  string body;
  put(body, rows.size(), 2);
  vector<unsigned> dates;
  unsigned previous = 0;
  for (auto row : rows) {
    auto date = readLE(row->data() + 7, 2);
    dates.push_back((date - previous) & 65535);
    previous = date;
  }
  for (unsigned field = 0; field < 23; ++field) {
    for (size_t i = 0; i < rows.size(); ++i) {
      const auto &row = *rows[i];
      if (field == 7 || field == 8)
        body += char(dates[i] >> ((field - 7) * 8));
      else if (field < 20 || row[6])
        body += row[field];
    }
  }
  for (auto row : rows)
    body.append(*row, (*row)[6] ? 23 : 20, string::npos);
  string gz(libdeflate_gzip_compress_bound(encoder, body.size()), '\0');
  auto size = libdeflate_gzip_compress(encoder, body.data(), body.size(),
                                       gz.data(), gz.size());
  require(size > 0);
  return size + 2;
}

int main(int argc, char **argv) {
  if (argc != 5)
    return 2;
  const string month = argv[1];
  const fs::path stage = argv[2];
  const unsigned width = stoul(argv[4]);
  if (width != 4800 && width != 8192)
    return 2;
  if (!fs::exists(stage))
    buildStage(month, stage);
  string stagedMonth;
  ifstream(stage / "complete") >> stagedMonth;
  require(stagedMonth == month);

  ofstream csv(argv[3]);
  csv.exceptions(ios::failbit | ios::badbit);
  csv << "pacote,grupo,paginas,registros,semente,maximo,folga,estouros_semente_"
         "0\n";
  const unsigned perPack = bytesPerPack / width;
  vector<libdeflate_compressor *> encoders(omp_get_max_threads());
  for (auto &encoder : encoders)
    encoder = libdeflate_alloc_compressor(6);
  for (unsigned pack = 0; pack < packs; ++pack) {
    vector<char> buffer(1 << 20);
    ifstream in;
    in.rdbuf()->pubsetbuf(buffer.data(), buffer.size());
    in.open(stage / to_string(pack), ios::binary);
    require(bool(in));
    array<vector<string>, groups> buckets;
    char header[2];
    while (in.read(header, 2)) {
      unsigned len = readLE(header, 2);
      require(len >= 20);
      string row(len, '\0');
      require(bool(in.read(row.data(), len)));
      unsigned group = (keyHash(readLE(row.data(), 6)) / packs) % groups;
      buckets[group].push_back(move(row));
    }
    require(in.eof() && in.gcount() == 0);
    struct Result {
      unsigned pages, seed, maximum, initialOverflow;
    };
    array<Result, groups> results{};
#pragma omp parallel for schedule(dynamic, 1)
    for (unsigned group = 0; group < groups; ++group) {
      unsigned count = perPack / groups + unsigned(group < perPack % groups);
      auto &result = results[group];
      result.pages = count;
      auto *encoder = encoders[omp_get_thread_num()];
      for (unsigned seed = 0; seed < 256; ++seed) {
        vector<vector<const string *>> pages(count);
        for (const auto &row : buckets[group]) {
          auto hash = keyHash(readLE(row.data(), 6));
          auto slot =
              seed ? mix(hash ^ (0x9e3779b1u * seed)) : hash / (packs * groups);
          pages[slot % count].push_back(&row);
        }
        unsigned maximum = 0, overflow = 0;
        for (auto &page : pages) {
          unsigned size = compressedPage(page, encoder);
          maximum = max(maximum, size);
          if (size > width)
            ++overflow;
          if (overflow && seed)
            break;
        }
        if (!seed)
          result.initialOverflow = overflow;
        if (!overflow) {
          result.seed = seed;
          result.maximum = maximum;
          break;
        }
      }
    }
    for (unsigned group = 0; group < groups; ++group) {
      const auto &r = results[group];
      require(r.maximum > 0);
      csv << pack << ',' << group << ',' << r.pages << ','
          << buckets[group].size() << ',' << r.seed << ',' << r.maximum << ','
          << width - r.maximum << ',' << r.initialOverflow << '\n';
    }
    csv.flush();
    cerr << "Pacote " << pack + 1 << '/' << packs << " validado\n";
  }
  for (auto *encoder : encoders)
    libdeflate_free_compressor(encoder);
  return 0;
}
