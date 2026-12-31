#pragma once
#include <cstdint>
#include <queue>
#include <string>
#include <unordered_map>
#include <vector>
using namespace std;
using U = uint32_t;
using L = uint64_t;
struct Campo {
  unordered_map<string, U> ids;
  vector<U> freq, depth;
  L bytes = 4, presentes = 0;
  U add(const string &s) {
    if (!s.empty() && s != "0")
      presentes++;
    auto [it, novo] = ids.emplace(s, freq.size());
    if (novo) {
      freq.push_back(0);
      bytes += s.size() + 5;
    }
    freq[it->second]++;
    return it->second;
  }
  void huffman() {
    using Par = pair<L, U>;
    priority_queue<Par, vector<Par>, greater<Par>> q;
    vector<int> pai(freq.size(), -1);
    for (U i = 0; i < freq.size(); i++)
      if (freq[i])
        q.emplace(freq[i], i);
    while (q.size() > 1) {
      auto a = q.top();
      q.pop();
      auto b = q.top();
      q.pop();
      pai[a.second] = pai[b.second] = pai.size();
      q.emplace(a.first + b.first, pai.size());
      pai.push_back(-1);
    }
    depth.resize(pai.size());
    for (int i = int(pai.size()) - 2; i >= 0; i--)
      if (pai[i] >= 0)
        depth[i] = depth[pai[i]] + 1;
  }
};
