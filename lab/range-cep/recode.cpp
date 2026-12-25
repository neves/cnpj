// Transcode only opening dates and CNAE. Preserve the other fields bit for bit.
#include "prefix-codec.hpp"
const string path = "tmp/range-cep/";
Dict load(string name) {
  Dict d;
  ifstream f(path + name, ios::binary);
  f.read((char *)d.data, sizeof d.data);
  assert(f.gcount() > 0 && f.eof());
  return d;
}
struct Codes {
  vector<U> days, lookup = vector<U>(10000000);
  U width;
  Canon cnae;
  Dict &start(Dict &d) {
    U n = d.get(10);
    width = d.get(4);
    while (n--)
      days.push_back(d.get(16));
    d.pos += 2331 + 1062;
    return d;
  }
  Codes(Dict &d) : cnae(start(d), 24, lookup) {}
};
int main() {
  auto joint = load("joint-3.dict"), compact = load("compact.dict"),
       reasons = load("reasons.dict");
  Codes old(joint), now(compact);
  vector<U> lookup(32768);
  joint.pos = 8014 + 2331;
  Canon flags(joint, 15, lookup);
  joint.pos += 11222 + 3;
  Canon zip(joint, 27, lookup);
  joint.pos += 3;
  Canon tel(joint, 27, lookup);
  vector<pair<U, U>> symbols;
  U n = reasons.get(10);
  for (U i = 0; i < n; i++) {
    symbols.emplace_back(reasons.get(5), i);
    reasons.get(10);
    if (reasons.get(1))
      reasons.get(16);
  }
  sort(symbols.begin(), symbols.end());
  U counts[32] = {}, first[32] = {}, base[32] = {};
  for (auto [l, i] : symbols)
    counts[l]++;
  for (U k = 1; k < 32; k++) {
    base[k] = base[k - 1] + counts[k - 1];
    first[k] = 2 * (first[k - 1] + counts[k - 1]);
  }
  ifstream f(path + "status-details.bin", ios::binary);
  ofstream out(path + "records.tmp", ios::binary);
  U total = 0;
  for (bool branch : {false, true}) {
    U N = branch ? 42500 : 444000, L = branch ? 1016 : 966;
    for (U i = 0; i < N; i++) {
      Block b;
      assert(f.read((char *)b.data, L));
      U rows = branch ? b.get(8) : (99999999 - i) / N + 1;
      for (U j = 0; j < rows; j++) {
        U root = i + j * N, order = 1;
        if (branch) {
          U q = b.get(12), v = b.get(5) + 2;
          order = v == 33 ? b.get(21) : v / 10 * 36 + v % 10;
          root = q * N + (i + N - 7919ULL * (order - 1) % N) % N;
        }
        U code = 0, l = 0;
        do {
          code = 2 * code + b.get(1);
          l++;
          assert(l < 32);
        } while (code - first[l] >= counts[l]);
        U token = symbols[base[l] + code - first[l]].second;
        if (!token) {
          assert(!branch);
          continue;
        }
        Block r;
        auto copy = [&](U start) {
          U end = b.pos;
          b.pos = start;
          while (b.pos < end) {
            U len = min(24u, end - b.pos);
            r.put(b.get(len), len);
          }
        };
        U start = b.pos;
        if (token >= 66) {
          if (b.get(13) >= 8064)
            b.get(9);
          copy(start);
        } else if (token == 1) {
          if (branch)
            r.putDate(b.getDate());
          else {
            U x = b.get(5),
              day = x == 31 ? b.get(16) : old.days[root / 200000] + x - 15;
            int delta = int(day) - int(now.days[root / 2000000]);
            if (abs(delta) < 128)
              r.put(delta + 127, 8);
            else {
              r.put(255, 8);
              r.put(day, 16);
            }
          }
          start = b.pos;
          if (flags.readCode(b) == UINT_MAX)
            b.get(15);
          copy(start);
          U c = old.cnae.readCode(b);
          if (c == UINT_MAX)
            c = b.get(24);
          now.cnae.put(r, now.lookup.at(c), c);
          start = b.pos;
          b.get(zip.readCode(b) == UINT_MAX ? 27 : 20);
          U phones = !b.get(1) ? 1 : !b.get(1) ? 0 : b.get(1) ? 1 : 2;
          while (phones--) {
            if (b.get(1))
              b.get(7);
            b.get(tel.readCode(b) == UINT_MAX ? 27 : 20);
          }
          copy(start);
        }
        assert(r.pos < 256 && token < 256 && root < 100000000);
        out.write((char *)&root, 4);
        if (branch)
          out.write((char *)&order, 4);
        out.put(token);
        out.put(r.pos);
        out.write((char *)r.data, (r.pos + 7) / 8);
        total++;
      }
      while (b.pos < L * 8)
        assert(!b.get(min(24u, L * 8 - b.pos)));
    }
    cout << total << endl;
  }
  assert(total == 74791845 && f.peek() == EOF);
  out.close();
  assert(out);
}
