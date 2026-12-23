#ifdef NDEBUG
#error This experiment requires assertions
#endif
#include <omp.h>
// Prepare a stratified sample from the existing 256 gzip/stride exports.
// g++ -std=c++17 -O3 -fopenmp sample.cpp -ldeflate -lyyjson -o sample
#include <array>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <libdeflate.h>
#include <set>
#include <string>
#include <vector>
#include <yyjson.h>
using namespace std;
namespace fs = std::filesystem;
constexpr int files = 20000, shards = 256, bins = 4608, stride = 2560;
struct Stats {
  array<int, files> counts{}, bytes{};
  set<string> codes[3];
  set<int> flags;
  int maxLength = 0, prefixes = 0, badDv = 0, old = 0;
};
int main(int argc, char **argv) {
  if (argc != 3)
    return 1;
  fs::path dest(argv[2]);
  fs::create_directories(dest);
  vector<Stats> stats(4);
  // Keep the sample in per-shard buffers so output order is deterministic.
  vector<array<string, 200>> sample(shards);
  array<bool, files> take{};
  unsigned seed = 202612;
  for (int i = 0; i < files; i += 100) {
    seed = 1664525 * seed + 1013904223;
    take[i + ((seed >> 8) % 100)] = true;
  }
#pragma omp parallel num_threads(4)
  {
    auto d = libdeflate_alloc_decompressor();
    vector<unsigned char> b((bins - 1) * stride + 4096);
    char raw[65536], z[4096];
#pragma omp for schedule(static)
    for (int j = 0; j < shards; j++) {
      auto &s = stats[omp_get_thread_num()];
      ifstream f(fs::path(argv[1]) / (to_string(j) + ".bin"), ios::binary);
      f.read((char *)b.data(), b.size());
      assert(f);
      for (int i = 0; i < bins; i++) {
        auto h = b.data() + stride * i;
        int o = h[0] + 256 * h[1], n = h[2] + 256 * h[3];
        assert(o >= 4 && o < stride && n > 0 && o + n + 4 <= 4096);
        int a = min(n, stride - o);
        memcpy(z, h + o, a);
        memcpy(z + a, h + stride + 4, n - a);
        size_t len;
        assert(!libdeflate_gzip_decompress(d, z, n, raw, sizeof raw, &len));
        auto doc = yyjson_read(raw, len, 0);
        assert(doc);
        size_t x, m;
        yyjson_val *r;
        yyjson_arr_foreach(yyjson_doc_get_root(doc), x, m, r) {
          auto val = [&](int k) { return yyjson_arr_get(r, k); };
          auto str = [&](int k) { return yyjson_get_str(val(k)); };
          string id = str(0);
          assert(id.size() == 14);
          for (int u = 12; u <= 13; u++) {
            int sum = 0;
            for (int l = 0; l < u; l++)
              sum += (id[l] - 48) * (2 + (u - 1 - l) % 8);
            s.badDv += sum * 10 % 11 % 10 != id[u] - 48;
          }
          int root = stoi(id.substr(0, 8)),
              ord = stoi(id.substr(8, 4), nullptr, 36);
          int file = (root + 7919LL * (ord - 1)) % files;
          s.counts[file]++;
          int k = 0;
          for (int col : {2, 3, 6})
            s.codes[k++].insert(str(col));
          auto flag = [&](int col) {
            return yyjson_is_null(val(col)) ? 2 : yyjson_get_int(val(col));
          };
          s.flags.insert(flag(11) * 3 + flag(12));
          if (str(4) && atoi(str(4)) < 19500101)
            s.old++;
          for (int col : {1, 7, 8, 9, 10}) {
            int n = yyjson_get_len(val(col));
            s.bytes[file] += n;
            s.maxLength = max(s.maxLength, n);
          }
          if (str(1) && strncmp(str(1),
                                (id.substr(0, 2) + "." + id.substr(2, 3) + "." +
                                 id.substr(5, 3) + " ")
                                    .c_str(),
                                11) == 0)
            s.prefixes++;
          if (take[file]) {
            auto row = yyjson_val_write(r, 0, nullptr);
            assert(row);
            auto &lines = sample[j][file / 100];
            lines.append(row);
            lines += '\n';
            free(row);
          }
        }
        yyjson_doc_free(doc);
      }
    }
    libdeflate_free_decompressor(d);
  }
  Stats total;
  for (auto &s : stats) {
    for (int i = 0; i < files; i++) {
      total.counts[i] += s.counts[i];
      total.bytes[i] += s.bytes[i];
    }
    for (int k = 0; k < 3; k++)
      total.codes[k].merge(s.codes[k]);
    total.flags.merge(s.flags);
    total.maxLength = max(total.maxLength, s.maxLength);
    total.prefixes += s.prefixes;
    total.badDv += s.badDv;
    total.old += s.old;
  }
  ofstream dict(dest / "codes.json");
  dict << "[";
  for (int k = 0; k < 3; k++) {
    if (k)
      dict << ",";
    dict << "\"";
    for (auto &v : total.codes[k])
      dict << v;
    dict << "\"";
  }
  dict << "]\n";
  ofstream counts(dest / "files.csv");
  counts << "id,rows,strings,sample\n";
  for (int i = 0; i < files; i++) {
    counts << i << "," << total.counts[i] << "," << total.bytes[i] << ","
           << take[i] << "\n";
    if (take[i]) {
      ofstream out(dest / (to_string(i) + ".jsonl"));
      for (auto &shard : sample)
        out << shard[i / 100];
      assert(out);
    }
  }
  printf("max length %d, prefixes %d, DV errors %d, old dates %d, flags",
         total.maxLength, total.prefixes, total.badDv, total.old);
  for (auto x : total.flags)
    printf(" %d", x);
  puts("");
}
