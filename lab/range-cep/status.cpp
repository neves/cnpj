#include "status.hpp"
#include "prefix-codec.hpp"
#include "reasons.hpp"
// 0 ausente, 1 ativa, 2 baixada, 3 nula, 4 suspensa, 5 inapta.
U state(U id) {
  if (!id)
    return 1;
  switch (numericStatus(id) / 100) {
  case 8:
    return 2;
  case 1:
    return 3;
  case 3:
    return 4;
  case 4:
    return 5;
  default:
    abort();
  }
}
U sizeState(U v) { return v < 3 ? 2 : 4; }
void putState(Block &b, U v) {
  b.put(min(v, 3u), 2);
  if (v >= 3)
    b.put(v - 3, 2);
}
U getState(Block &b) {
  U v = b.get(2);
  return v < 3 ? v : 3 + b.get(2);
}
struct Key {
  U root, order, id;
};
int main(int argc, char **argv) {
  bool details = argc == 2 && string_view(argv[1]) == "--details";
  assert(argc == 1 || details);
  Reasons reasons;
  U absent = 100000000;
  vector<U> idx(100000000);
  vector<Rec> active(6);
  vector<Key> branches;
  U counts[6] = {};
  each([&](Row r) {
    U id = state(r.status);
    counts[id]++;
    if (id == 1) {
      id = active.size();
      active.push_back({r.date, r.flags, r.cnae, r.cep, r.a, r.b, r.extra});
    } else if (details) {
      id = Reasons::id(r);
      reasons.freq.at(id - Reasons::raw)++;
    }
    if (r.o == 1) {
      absent--;
      assert(!idx[r.root]);
      idx[r.root] = id;
    } else
      branches.push_back({r.root, r.o, id});
  });
  if (details)
    reasons.build(counts[1], absent);
  for (U c : counts)
    printf("%u ", c);
  puts("");
  fflush(stdout);
  Dict dict;
  auto f = fopen("tmp/range-cep/joint-3.dict", "rb");
  assert(f && fread(dict.data, 1, 3071, f) == 3071 && fgetc(f) == EOF &&
         !fclose(f));
  vector<U> fc(32768), cc(10000000), zc, pc;
  withCodec(
      dict, 3071, true, true, false, fc, cc, zc, pc,
      [&](auto encode, auto verify, bool &relative, const auto &, U, U,
          U &mask) {
        auto length = [&](U id, U root) {
          if (details) {
            Block b;
            reasons.write(b, id);
            if (id && id < Reasons::raw)
              encode(b, active[id], root);
            return b.pos;
          }
          if (id < 6)
            return sizeState(id);
          Block b;
          encode(b, active[id], root);
          return 2 + b.pos;
        };
        U checked = 0;
        auto record = [&](Block &b, U id, U root, bool read) {
          if (details) {
            if (read) {
              reasons.verify(b, id);
              checked += !!id;
              if (id && id < Reasons::raw)
                verify(b, active[id], root);
            } else {
              reasons.write(b, id);
              if (id && id < Reasons::raw)
                encode(b, active[id], root);
            }
            return;
          }
          U v = id >= 6 ? 1 : id;
          if (read) {
            assert(getState(b) == v);
            checked += !!v;
            if (v == 1)
              verify(b, active[id], root);
          } else {
            putState(b, v);
            if (v == 1)
              encode(b, active[id], root);
          }
        };
        vector<unsigned char> lens(idx.size());
        for (U i = 0; i < idx.size(); i++) {
          U len = length(idx[i], i);
          assert(len <= 255);
          lens[i] = len;
        }
        U N = 0, L = 0, best = UINT_MAX;
        for (U n = 340000; n <= 550000; n += 1000) {
          vector<U> s(n);
          for (U i = 0; i < idx.size(); i += n) {
            U len = min<U>(n, idx.size() - i);
            for (U j = 0; j < len; j++)
              s[j] += lens[i + j];
          }
          U l = (*max_element(s.begin(), s.end()) + 7) / 8;
          if (l <= 1024 && l * n < best) {
            N = n;
            L = l;
            best = l * n;
          }
        }
        assert(N);
        printf("roots %u %u %u\n", N, L, best);
        fflush(stdout);
        f = fopen(details ? "tmp/range-cep/status-details.bin"
                          : "tmp/range-cep/status.bin",
                  "wb");
        assert(f);
        for (U i = 0; i < N; i++) {
          Block b;
          for (U x = i; x < idx.size(); x += N)
            record(b, idx[x], x, false);
          U end = b.pos;
          b.pos = 0;
          for (U x = i; x < idx.size(); x += N)
            record(b, idx[x], x, true);
          assert(end == b.pos && end <= 8 * L && fwrite(b.data, 1, L, f) == L);
        }
        relative = false;
        mask = 32;
        vector<U> costs;
        for (auto &r : branches)
          costs.push_back(length(r.id, r.root) + orderBits(r.order));
        U M = 0, K = 0;
        best = UINT_MAX;
        for (U m = 25000; m <= 80000; m += 250) {
          vector<U> s(m, 8);
          U w = width(99999999 / m);
          for (U j = 0; j < branches.size(); j++) {
            auto &r = branches[j];
            s[bucket(r.root, r.order, m)] += w + costs[j];
          }
          U k = (*max_element(s.begin(), s.end()) + 7) / 8;
          if (k <= 1024 && k * m < best) {
            M = m;
            K = k;
            best = m * k;
          }
        }
        assert(M);
        printf("branches %u %u %u\n", M, K, best);
        vector<vector<U>> groups(M);
        for (U j = 0; j < branches.size(); j++) {
          auto &r = branches[j];
          groups[bucket(r.root, r.order, M)].push_back(j);
        }
        U w = width(99999999 / M);
        for (U i = 0; i < M; i++) {
          Block b;
          auto &g = groups[i];
          b.put(g.size(), 8);
          for (auto j : g) {
            auto &r = branches[j];
            b.put(r.root / M, w);
            U v = shortOrder(r.order);
            b.put(v, 5);
            if (v == 31)
              b.put(r.order, 21);
            record(b, r.id, r.root, false);
          }
          U end = b.pos;
          b.pos = 0;
          assert(b.get(8) == g.size());
          set<pair<U, U>> seen;
          for (auto j : g) {
            auto &r = branches[j];
            U q = b.get(w), v = b.get(5) + 2,
              o = v == 33 ? b.get(21) : v / 10 * 36 + v % 10;
            U root = q * M + (i + M - 7919ULL * (o - 1) % M) % M;
            assert(root == r.root && o == r.order &&
                   seen.emplace(root, o).second);
            record(b, r.id, root, true);
          }
          assert(b.pos == end && end <= K * 8 && fwrite(b.data, 1, K, f) == K);
        }
        assert(!fclose(f) && checked == 74791846);
        printf("%u verified %u bytes\n", checked, N * L + M * K);
      });
}
