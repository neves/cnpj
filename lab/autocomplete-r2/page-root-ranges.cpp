#define main redistribution_main
#include "page-redistribution.cpp"
#undef main
#include <random>
#include <unordered_set>

constexpr unsigned rootSpan = 118,
                   rootPages = (100000000 + rootSpan - 1) / rootSpan;
constexpr unsigned branchPages = 1048576 - rootPages;
constexpr array<double, 2> growth{102116.41666666667, 391639.5833333333};

unsigned wireOrder(unsigned decimal) {
  unsigned order = 0, place = 1;
  for (; decimal; decimal /= 10, place *= 36)
    order += (decimal % 10) * place;
  return order;
}

unsigned address(uint64_t key) {
  const auto order = key & 0x1fffff;
  const auto root = key >> 21;
  return order == 1 ? root / rootSpan
                    : rootPages + (root + 7919 * (order - 2)) % branchPages;
}

size_t measure(vector<string> &rows, bool main, unsigned page,
               libdeflate_compressor *encoder, string *frame = nullptr) {
  sort(rows.begin(), rows.end(), [](const auto &a, const auto &b) {
    return readLE(a.data(), 6) < readLE(b.data(), 6);
  });
  string body;
  put(body, rows.size(), 2);
  if (main) {
    string bitmap((rootSpan + 7) / 8, '\0');
    for (const auto &row : rows) {
      unsigned relative = (readLE(row.data(), 6) >> 21) - page * rootSpan;
      require(relative < rootSpan);
      bitmap[relative / 8] |= 1 << (relative % 8);
    }
    body += bitmap;
  } else {
    for (auto &row : rows) {
      auto key = readLE(row.data(), 6);
      auto q = (key >> 21) / branchPages;
      auto compact = q << 21 | (key & 0x1fffff);
      for (unsigned i = 0; i < 4; ++i)
        row[i] = char(compact >> (8 * i));
    }
    for (unsigned field = 0; field < 4; ++field)
      for (const auto &row : rows)
        body += row[field];
  }
  unsigned previous = 0;
  for (auto &row : rows) {
    unsigned date = readLE(row.data() + 7, 2);
    row[7] = char(date - previous);
    row[8] = char((date - previous) >> 8);
    previous = date;
  }
  for (unsigned field = 6; field < 23; ++field)
    for (const auto &row : rows)
      if (field < 20 || row[6])
        body += row[field];
  for (const auto &row : rows)
    body.append(row, row[6] ? 23 : 20, string::npos);
  string gz(libdeflate_gzip_compress_bound(encoder, body.size()), '\0');
  auto bytes = libdeflate_gzip_compress(encoder, body.data(), body.size(),
                                        gz.data(), gz.size());
  require(bytes != 0);
  if (frame) {
    require(bytes + 2 <= 8192);
    frame->clear();
    put(*frame, bytes, 2);
    frame->append(gz, 0, bytes);
    frame->resize(8192, '\0');
  }
  return bytes + 2;
}

void addRow(vector<string> &rows, const vector<const string *> &donors,
            uint64_t key, mt19937 &rng) {
  auto row =
      *donors[uniform_int_distribution<size_t>(0, donors.size() - 1)(rng)];
  for (unsigned i = 0; i < 6; ++i)
    row[i] = char(key >> (8 * i));
  rows.push_back(move(row));
}

#ifndef CNPJ_ROOT_RANGES_LIBRARY
int main(int argc, char **argv) {
  if (argc != 2 && argc != 5)
    return 2;
  const unsigned sampleRate = argc == 5 ? stoul(argv[2]) : 32;
  const unsigned residue = argc == 5 ? stoul(argv[3]) : 0;
  const unsigned onlyMonth = argc == 5 ? stoul(argv[4]) : 0;
  require(sampleRate && 1048576 % sampleRate == 0 && residue < sampleRate);
  fs::path stage = argv[1];
  const unsigned sampledPages = 1048576 / sampleRate;
  vector<vector<string>> sample(sampledPages);
  array<array<uint64_t, 2>, 2> counts{};
  for (unsigned pack = 0; pack < packs; ++pack) {
    vector<char> buffer(1 << 20);
    ifstream in;
    in.rdbuf()->pubsetbuf(buffer.data(), buffer.size());
    in.open(stage / to_string(pack), ios::binary);
    require(bool(in));
    char header[2], bytes[512];
    while (in.read(header, 2)) {
      unsigned length = readLE(header, 2);
      require(length >= 20 && length <= sizeof(bytes));
      require(bool(in.read(bytes, length)));
      auto key = readLE(bytes, 6);
      if (!numericWireOrder(key & 0x1fffff))
        continue;
      unsigned page = address(key);
      ++counts[page >= rootPages][unsigned(bytes[6])];
      if (page % sampleRate == residue)
        sample[page / sampleRate].emplace_back(bytes, length);
    }
    require(in.eof() && in.gcount() == 0);
    if (pack % 8 == 7)
      cerr << "Read " << pack + 1 << "/32 staging groups\n";
  }
  require(counts[0][0] + counts[0][1] + counts[1][0] + counts[1][1] ==
          74791845);
  cerr << "Primary " << counts[0][0] << ' ' << counts[0][1] << "; branches "
       << counts[1][0] << ' ' << counts[1][1] << '\n';
  array<array<vector<const string *>, 2>, 2> donors;
  for (unsigned i = 0; i < sampledPages; ++i)
    for (const auto &row : sample[i])
      donors[i * sampleRate + residue >= rootPages][unsigned(row[6])].push_back(
          &row);

  vector<libdeflate_compressor *> encoders(omp_get_max_threads());
  for (auto &encoder : encoders)
    encoder = libdeflate_alloc_compressor(6);
  const double freeRoots = 100000000 - counts[0][0] - counts[0][1];
  cout << "year,lane,pages,overflow,max,records\n";
  for (unsigned months : {0u, 48u, 60u, 72u}) {
    if (onlyMonth && months != onlyMonth)
      continue;
    array<double, 2> extraPrimary{}, extraBranch{};
    for (unsigned base = 0; base < 2; ++base) {
      extraPrimary[base] = months * growth[base] * counts[0][base] /
                           (counts[0][base] + counts[1][base]);
      extraBranch[base] = months * growth[base] - extraPrimary[base];
    }
    const double scale =
        min(1.0, freeRoots / max(1.0, extraPrimary[0] + extraPrimary[1]));
    for (unsigned base = 0; base < 2; ++base) {
      extraBranch[base] += extraPrimary[base] * (1 - scale);
      extraPrimary[base] *= scale;
    }
    vector<size_t> sizes(sampledPages), records(sampledPages);
#pragma omp parallel for schedule(dynamic, 64)
    for (unsigned i = 0; i < sampledPages; ++i) {
      unsigned page = i * sampleRate + residue;
      bool primary = page < rootPages;
      auto rows = sample[i];
      if (months) {
        mt19937 rng(202612 + page);
        if (primary) {
          array<bool, rootSpan> occupied{};
          for (const auto &row : rows)
            occupied[(readLE(row.data(), 6) >> 21) % rootSpan] = true;
          for (unsigned relative = 0;
               relative < rootSpan && page * rootSpan + relative < 100000000;
               ++relative) {
            if (occupied[relative])
              continue;
            double draw = generate_canonical<double, 32>(rng) * freeRoots;
            if (draw < extraPrimary[0] + extraPrimary[1])
              addRow(rows, donors[0][draw >= extraPrimary[0]],
                     (uint64_t(page * rootSpan + relative) << 21) | 1, rng);
          }
        } else {
          unordered_set<uint64_t> occupied;
          for (const auto &row : rows)
            occupied.insert(readLE(row.data(), 6));
          for (unsigned base = 0; base < 2; ++base) {
            unsigned count = poisson_distribution<unsigned>(extraBranch[base] /
                                                            branchPages)(rng);
            for (unsigned j = 0; j < count; ++j) {
              uint64_t key;
              do {
                uint64_t order = wireOrder(2 + rng() % 128);
                unsigned relative = (page - rootPages + branchPages -
                                     (7919 * (order - 2)) % branchPages) %
                                    branchPages;
                unsigned root = relative + branchPages * (rng() % 497);
                key = (uint64_t(root) << 21) | order;
              } while (!occupied.insert(key).second);
              addRow(rows, donors[1][base], key, rng);
            }
          }
        }
      }
      records[i] = rows.size();
      sizes[i] = measure(rows, primary, page, encoders[omp_get_thread_num()]);
    }
    for (unsigned lane = 0; lane < 2; ++lane) {
      unsigned pages = 0, overflow = 0;
      size_t maximum = 0, total = 0;
      for (unsigned i = 0; i < sampledPages; ++i)
        if (unsigned(i * sampleRate + residue >= rootPages) == lane) {
          ++pages;
          overflow += sizes[i] > 8192;
          maximum = max(maximum, sizes[i]);
          total += records[i];
        }
      cout << 2026 + months / 12 << ',' << (lane ? "branches" : "primary")
           << ',' << pages << ',' << overflow << ',' << maximum << ',' << total
           << endl;
    }
  }
  for (auto *encoder : encoders)
    libdeflate_free_compressor(encoder);
  return 0;
}

#endif
