#define CNPJ_ROOT_RANGES_LIBRARY
#include "page-root-ranges.cpp"

int main(int argc, char **argv) {
  if (argc < 4)
    return 2;
  constexpr unsigned pagesPerObject = 65536;
  const fs::path stage = argv[1], output = argv[2];
  string month;
  ifstream(stage / "complete") >> month;
  require(!month.empty());
  fs::create_directories(output);

  array<int, 16> slots;
  slots.fill(-1);
  vector<unsigned> objects;
  for (int i = 3; i < argc; ++i) {
    unsigned id = stoul(argv[i]);
    require(id < slots.size() && slots[id] == -1);
    slots[id] = objects.size();
    objects.push_back(id);
  }
  vector<vector<string>> pages(objects.size() * pagesPerObject);
  for (unsigned pack = 0; pack < packs; ++pack) {
    vector<char> buffer(1 << 20);
    ifstream in;
    in.rdbuf()->pubsetbuf(buffer.data(), buffer.size());
    in.open(stage / to_string(pack), ios::binary);
    require(bool(in));
    char header[2], row[512];
    while (in.read(header, 2)) {
      unsigned length = readLE(header, 2);
      require(length >= 20 && length <= sizeof(row));
      require(bool(in.read(row, length)));
      auto key = readLE(row, 6);
      if (!numericWireOrder(key & 0x1fffff))
        continue;
      auto page = address(key);
      int slot = slots[page / pagesPerObject];
      if (slot >= 0)
        pages[unsigned(slot) * pagesPerObject + page % pagesPerObject]
            .emplace_back(row, length);
    }
    require(in.eof() && in.gcount() == 0);
  }

  const int threads = min(6, omp_get_max_threads());
  vector<libdeflate_compressor *> encoders(threads);
  for (auto &encoder : encoders) {
    encoder = libdeflate_alloc_compressor(6);
    require(encoder != nullptr);
  }
  for (unsigned slot = 0; slot < objects.size(); ++slot) {
    unsigned object = objects[slot];
    auto name = to_string(100 + object).substr(1) + ".bin";
    auto partial = output / (name + ".partial");
    ofstream out(partial, ios::binary);
    out.exceptions(ios::failbit | ios::badbit);
    constexpr unsigned batchSize = 128;
    array<string, batchSize> frames;
    uint64_t records = 0;
    for (unsigned start = 0; start < pagesPerObject; start += batchSize) {
#pragma omp parallel for num_threads(threads)
      for (unsigned j = 0; j < batchSize; ++j) {
        const unsigned page = start + j;
        const unsigned id = object * pagesPerObject + page;
        auto &rows = pages[slot * pagesPerObject + page];
        measure(rows, id < rootPages, id, encoders[omp_get_thread_num()],
                &frames[j]);
      }
      for (unsigned j = 0; j < batchSize; ++j) {
        records += pages[slot * pagesPerObject + start + j].size();
        out.write(frames[j].data(), frames[j].size());
      }
    }
    out.close();
    fs::rename(partial, output / name);
    cout << name << ' ' << records << " records" << endl;
  }
  for (auto *encoder : encoders)
    libdeflate_free_compressor(encoder);
}
