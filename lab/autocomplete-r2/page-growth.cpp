// Reuse the staging reader's wire format, page hash and compressor.
#define main redistribution_main
#include "page-redistribution.cpp"
#undef main
#include <cmath>
#include <random>
#include <unordered_set>

int main(int argc, char **argv) {
  if (argc != 2)
    return 2;
  constexpr unsigned width = 8192, pagesPerPack = 32768;
  constexpr unsigned syntheticOrder =
      431901; // 9999 in the existing base-36 wire format
  constexpr array<unsigned, 3> months{48, 60, 72};
  constexpr array<double, 2> initial{28951681, 45840164};
  constexpr array<double, 2> monthly{102116.41666666667, 391639.5833333333};
  const fs::path stage = argv[1];
  string stagedMonth;
  ifstream(stage / "complete") >> stagedMonth;
  require(stagedMonth == "2026-12");
  array<bool, 3> rejected{};
  vector<libdeflate_compressor *> encoders(omp_get_max_threads());
  for (auto &encoder : encoders)
    encoder = libdeflate_alloc_compressor(6);
  cout << "ano,pacote,registros,paginas,estouros,maximo,pagina_maxima\n";

  for (unsigned pack = 0; pack < packs && !all_of(
                                              rejected.begin(), rejected.end(),
                                              [](bool x) { return x; });
       ++pack) {
    ifstream in(stage / to_string(pack), ios::binary);
    require(bool(in));
    array<vector<string>, 2> original, synthetic;
    unordered_set<uint64_t> occupied;
    char header[2];
    while (in.read(header, 2)) {
      unsigned len = readLE(header, 2);
      require(len >= 20);
      string row(len, '\0');
      require(bool(in.read(row.data(), len)));
      auto key = readLE(row.data(), 6);
      if (!numericWireOrder(key & 0x1fffff))
        continue;
      if ((key & 0x1fffff) == syntheticOrder)
        occupied.insert(key);
      original[unsigned(row[6])].push_back(move(row));
    }
    require(in.eof() && in.gcount() == 0);

    auto additions = [&](unsigned base, unsigned horizon) {
      return size_t(llround(original[base].size() * monthly[base] * horizon /
                            initial[base]));
    };
    mt19937 rand(202612u + pack);
    unsigned root = 0;
    for (unsigned base = 0; base < 2; ++base) {
      auto count = additions(base, months.back());
      synthetic[base].reserve(count);
      uniform_int_distribution<size_t> donor(0, original[base].size() - 1);
      for (size_t i = 0; i < count; ++i) {
        uint64_t key;
        do {
          require(root < 100000000);
          key = (uint64_t(root++) << 21) | syntheticOrder;
        } while (keyHash(key) % packs != pack || occupied.contains(key));
        string row = original[base][donor(rand)];
        for (unsigned j = 0; j < 6; ++j)
          row[j] = char(key >> (8 * j));
        synthetic[base].push_back(move(row));
      }
    }

    for (size_t horizon = 0; horizon < months.size(); ++horizon) {
      if (rejected[horizon])
        continue;
      vector<vector<const string *>> pages(pagesPerPack);
      auto place = [&](const string &row) {
        auto hash = keyHash(readLE(row.data(), 6));
        auto group = (hash / packs) % groups;
        auto slot = (hash / (packs * groups)) % (pagesPerPack / groups);
        pages[group * (pagesPerPack / groups) + slot].push_back(&row);
      };
      size_t records = 0;
      for (unsigned base = 0; base < 2; ++base) {
        for (const auto &row : original[base])
          place(row);
        auto count = additions(base, months[horizon]);
        for (size_t i = 0; i < count; ++i)
          place(synthetic[base][i]);
        records += original[base].size() + count;
      }
      vector<size_t> sizes(pagesPerPack);
#pragma omp parallel for schedule(dynamic, 32)
      for (unsigned page = 0; page < pagesPerPack; ++page)
        sizes[page] =
            compressedPage(pages[page], encoders[omp_get_thread_num()]);
      unsigned overflow = count_if(sizes.begin(), sizes.end(),
                                   [](auto size) { return size > width; });
      auto largest = max_element(sizes.begin(), sizes.end());
      rejected[horizon] = overflow > 0;
      cout << 2026 + months[horizon] / 12 << ',' << pack << ',' << records
           << ',' << pagesPerPack << ',' << overflow << ',' << *largest << ','
           << (largest - sizes.begin()) << endl;
    }
  }
  for (auto *encoder : encoders)
    libdeflate_free_compressor(encoder);
}
