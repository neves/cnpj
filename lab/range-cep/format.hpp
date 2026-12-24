#pragma once
#include <bits/stdc++.h>
#include <cassert>
using namespace std;
using U = unsigned;
struct Huff {
  struct Node {
    U v, l, r;
  };
  vector<Node> tree;
  vector<U> freq, code, bits;
  void add(U v) {
    if (v >= freq.size())
      freq.resize(v + 1);
    freq[v]++;
  }
  void visit(U i, U c, U n) {
    auto [v, l, r] = tree[i];
    if (!l && !r) {
      assert(n <= 32);
      bits[v] = n;
      code[v] = c;
      return;
    }
    visit(l, c * 2, n + 1);
    visit(r, c * 2 + 1, n + 1);
  }
  void build(FILE *f) {
    priority_queue<pair<U, U>, vector<pair<U, U>>, greater<>> heap;
    for (U i = 0; i < freq.size(); i++)
      if (freq[i]) {
        heap.push({freq[i], U(tree.size())});
        tree.push_back({i, 0, 0});
      }
    while (heap.size() > 1) {
      auto [a, l] = heap.top();
      heap.pop();
      auto [b, r] = heap.top();
      heap.pop();
      heap.push({a + b, U(tree.size())});
      tree.push_back({0, l, r});
    }
    bits.resize(freq.size());
    code.resize(freq.size());
    visit(tree.size() - 1, 0, 0);
    U n = tree.size();
    fwrite(&n, 4, 1, f);
    fwrite(tree.data(), sizeof(Node), n, f);
  }
} h[6];
struct Row {
  U root, o, date, flags, cnae, status, changed, cep, a, b, extra;
  uint64_t phone(int i) const {
    return (i ? b : a) + (uint64_t((extra >> (2 * i)) & 3) << 32);
  }
  U symbol(int i) const {
    if (i == 0)
      return flags;
    if (i == 1)
      return cnae;
    if (i == 2)
      return status;
    if (i == 3)
      return cep ? 1 + cep / 10000 : 0;
    return phone(i - 4) / 1000000;
  }
};
template <class F> void each(F fn) {
  for (int i = 0; i < 200; i++) {
    char p[128];
    sprintf(p, "tmp/range-cep/%03d.raw", i);
    auto f = fopen(p, "rb");
    assert(f);
    Row rows[1024];
    while (auto n = fread(rows, sizeof(Row), 1024, f))
      for (U j = 0; j < n; j++)
        fn(rows[j]);
    assert(feof(f));
    fclose(f);
  }
}
U bucket(U root, U o, U n) { return (root + 7919ULL * (o - 1)) % n; }
U width(U v) { return 32 - __builtin_clz(v); }

// Datas do C5/C6 em dias desde 23/10/1891.
constexpr U epoch1945 = 19655, missingDate = 65535, escapeDate = 32766,
            nullDate = 32767;
U dateCode(U day) {
  assert(day <= missingDate);
  if (day == missingDate)
    return nullDate;
  return day >= epoch1945 && day - epoch1945 < escapeDate ? day - epoch1945
                                                          : escapeDate;
}
U dateBits(U day) { return dateCode(day) == escapeDate ? 31 : 15; }
U situationDate(U day) { return day == 3357 ? missingDate : day; } // 01/01/1901
U rowDateBits(const Row &r) {
  return dateBits(r.date) + (r.status ? dateBits(situationDate(r.changed)) : 0);
}
