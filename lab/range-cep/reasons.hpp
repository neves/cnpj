#pragma once
#include "prefix-codec.hpp"
#include "status.hpp"
// Token 0 = ausente, 1 = ativa. Demais tokens combinam situação e motivo
// com uma data frequente ou com a indicação de data avulsa.
struct Reasons {
  static constexpr U raw = 1 << 30, start = 41296;
  vector<U> freq = vector<U>(128 * 65536), token = vector<U>(128 * 65536);
  vector<U> lengths, codes, values, first, base, count;
  U symbol(U id) const { return !id ? 0 : id < raw ? 1 : token[id - raw]; }
  static U id(const Row &r) {
    return raw + (r.status << 16) + situationDate(r.changed);
  }
  void build(U active, U absent) {
    vector<U> keys;
    for (U i = 0; i < freq.size(); i++)
      if (freq[i])
        keys.push_back(i);
    partial_sort(keys.begin(), keys.begin() + 64, keys.end(), [&](U a, U b) {
      return freq[a] != freq[b] ? freq[a] > freq[b] : a < b;
    });
    map<U, U> pos;
    Huff huf;
    auto add = [&](U v, U n) {
      auto [it, added] = pos.emplace(v, pos.size());
      if (added) {
        values.push_back(v);
        huf.freq.push_back(0);
      }
      huf.freq[it->second] += n;
      return it->second;
    };
    add(0, absent);
    add(1, active);
    uint64_t hits = 0;
    for (U j = 0; j < keys.size(); j++) {
      U i = keys[j], v = numericStatus(i >> 16);
      if (j < 64) {
        v |= raw | ((i & 65535) << 10);
        hits += freq[i];
      }
      token[i] = add(v, freq[i]);
    }
    FILE *tmp = tmpfile();
    assert(tmp);
    huf.build(tmp);
    fclose(tmp);
    lengths = huf.bits;
    Dict d;
    d.put(values.size(), 10);
    for (U i = 0; i < values.size(); i++) {
      d.put(lengths[i], 5);
      d.put(values[i] & 1023, 10);
      d.put(!!(values[i] & raw), 1);
      if (values[i] & raw)
        d.put(values[i] >> 10 & 65535, 16);
    }
    U bytes = (d.pos + 7) / 8;
    auto f = fopen("tmp/range-cep/reasons.dict", "wb");
    assert(f && fwrite(d.data, 1, bytes, f) == bytes && !fclose(f));
    printf("table %u bytes hits %llu\n", bytes, (unsigned long long)hits);
    Dict in;
    f = fopen("tmp/range-cep/reasons.dict", "rb");
    assert(f && fread(in.data, 1, bytes, f) == bytes && !fclose(f));
    U n = in.get(10);
    assert(n == values.size());
    vector<pair<U, U>> sorted;
    for (U i = 0; i < n; i++) {
      U l = in.get(5), v = in.get(10);
      if (in.get(1))
        v |= raw | (in.get(16) << 10);
      assert(l == lengths[i] && v == values[i]);
      sorted.emplace_back(l, i);
    }
    sort(sorted.begin(), sorted.end());
    codes.resize(n);
    first.resize(32);
    base.resize(32);
    count.resize(32);
    U c = 0, prev = 0;
    for (U j = 0; j < n; j++) {
      auto [l, i] = sorted[j];
      c <<= l - prev;
      if (!count[l]++) {
        first[l] = c;
        base[l] = j;
      }
      codes[i] = c++;
      prev = l;
    }
    vector<U> ordered;
    for (auto [l, i] : sorted)
      ordered.push_back(values[i]);
    values.swap(ordered);
  }
  U read(Block &b) const {
    U c = 0;
    for (U l = 1; l < 32; l++) {
      c = c * 2 + b.get(1);
      if (c - first[l] < count[l])
        return values[base[l] + c - first[l]];
    }
    abort();
  }
  void write(Block &b, U id) const {
    U t = symbol(id);
    b.put(codes[t], lengths[t]);
    if (t >= 66) {
      U day = id & 65535;
      if (day - start < 8064)
        b.put(day - start, 13);
      else {
        b.put(8064 + (day >> 9), 13);
        b.put(day & 511, 9);
      }
    }
  }
  void verify(Block &b, U id) const {
    U v = read(b);
    if (id < raw) {
      assert(v == !!id);
      return;
    }
    assert((v & 1023) == numericStatus((id - raw) >> 16));
    U day;
    if (v & raw)
      day = v >> 10 & 65535;
    else {
      U x = b.get(13);
      day = x < 8064 ? start + x : ((x - 8064) << 9) + b.get(9);
    }
    assert(day == (id & 65535));
  }
};
