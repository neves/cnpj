#include "layout.hpp"
using namespace layout;
constexpr U N = 772000, M = 60750;
int main() {
  Source s;
  Dict reason;
  auto input = s.reason;
  input.pos = 0;
  reason.put(input.get(10), 10);
  for (U len : s.lens) {
    input.get(5);
    reason.put(len, 5);
    reason.put(input.get(10), 10);
    U has = input.get(1);
    reason.put(has, 1);
    if (has)
      reason.put(input.get(16), 16);
  }
  ofstream d(dir + "pages.dict", ios::binary);
  auto compact = file("compact.dict");
  assert(compact.size() == 958);
  d.write((char *)compact.data(), compact.size());
  d.write((char *)reason.data, (reason.pos + 7) / 8);
  d.close();
  assert(d);
  ofstream out(dir + "pages.bin", ios::binary);
  vector<Byte> pages((N + 1) * 512);
  U skip = 0, written = 0;
  auto save = [&](U i, const Block &b) {
    U at = i * 512, n = (b.pos + 7) / 8, first = min(n, 510 - skip);
    assert(skip + n <= 1020);
    pages[at] = skip;
    pages[at + 1] = skip >> 8;
    memcpy(&pages[at + 2 + skip], b.data, first);
    skip = n - first;
    memcpy(&pages[at + 514], b.data + first, skip);
  };
  auto record = [&](Block &b, U pos) {
    U token = s.records[pos], len = s.records[pos + 1];
    b.put(s.code[token], s.lens[token]);
    for (U j = 0; j < len; j++)
      b.put((s.records[pos + 2 + j / 8] >> (j % 8)) & 1, 1);
    written++;
  };
  for (U i = 0; i < N; i++) {
    Block b;
    for (U r = i; r < 100000000; r += 8 * N) {
      U mask = 0;
      for (U j = 0; j < 8 && r + j * N < 100000000; j++)
        if (s.roots[r + j * N])
          mask |= 1 << j;
      if (!mask || mask == 255)
        b.put(mask == 255, 2);
      else {
        b.put(1, 1);
        b.put(mask, 8);
      }
      for (U j = 0; j < 8; j++)
        if (mask >> j & 1)
          record(b, s.roots[r + j * N]);
    }
    save(i, b);
  }
  assert(written == 71476473);
  out.write((char *)pages.data(), pages.size());
  cout << written << " " << out.tellp() << endl;
  pages.assign((M + 1) * 512, 0);
  skip = 0;
  vector<vector<U>> groups(M);
  auto &a = s.branches;
  for (U j = 0; j < a.size(); j++)
    groups[(a[j].root + 7919ULL * (a[j].id / 2 + 1)) % M].push_back(j);
  for (U i = 0; i < M; i++) {
    Block b;
    b.pos = 8;
    U count = 0;
    for (U j = 0; j < groups[i].size();) {
      auto v = a[groups[i][j]];
      U chunk = v.id / 2;
      b.put(v.root / M, 11);
      b.put(!!chunk, 1);
      if (chunk) {
        b.put(chunk <= 31 ? chunk : 0, 5);
        if (chunk > 31)
          b.put(chunk, 21);
      }
      U mask = 1 << (v.id % 2);
      if (j + 1 < groups[i].size()) {
        auto w = a[groups[i][j + 1]];
        if (w.root == v.root && w.id / 2 == chunk) {
          assert(mask == 1 && w.id % 2);
          mask = 3;
        }
      }
      b.put(mask, 2);
      for (U k = 0; k < 2; k++)
        if (mask >> k & 1)
          record(b, a[groups[i][j++]].pos);
      count++;
    }
    U end = b.pos;
    b.pos = 0;
    b.put(count, 8);
    b.pos = end;
    save(i, b);
  }
  out.write((char *)pages.data(), pages.size());
  cout << written << " " << out.tellp() << endl;
  assert(written == 74791846 && out.tellp() == 426369024);
  out.close();
  assert(out);
}
