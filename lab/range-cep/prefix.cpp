#include "prefix-codec.hpp"
int branches() {
  vector<BranchRow> rows;
  each([&](Row r) {
    if (!r.status && r.o != 1)
      rows.push_back(
          {r.root, r.o, {r.date, r.flags, r.cnae, r.cep, r.a, r.b, r.extra}});
  });
  assert(rows.size() == 1350380);
  Dict input;
  auto f = fopen("tmp/range-cep/combined-3.dict", "rb");
  assert(f && fread(input.data, 1, 3072, f) == 3072 && fgetc(f) == EOF &&
         !fclose(f));
  vector<U> fc(32768), cc(10000000), zc, pc;
  withCodec(input, 3072, true, true, false, fc, cc, zc, pc,
            [&](auto encode, auto verify, bool &relative, const auto &centers,
                U span, U bits, U &flagMask) {
              U hits = 0;
              for (auto &r : rows)
                hits += abs(int(r.data.date) - int(centers[r.root / span])) <
                        (1 << (bits - 1));
              printf("date hits %u/%zu\n", hits, rows.size());
              packBranches(rows, encode, verify, relative);
              relative = false;
              packBranches(rows, encode, verify, relative);
              flagMask = 32;
              packBranches(rows, encode, verify, relative, true);
            });
  return 0;
}
int main(int argc, char **argv) {
  if (argc == 2 && string_view(argv[1]) == "--branches")
    return branches();
  bool ddd = argc == 2 && string_view(argv[1]) == "--ddd";
  bool joint = argc == 2 && string_view(argv[1]) == "--joint";
  bool combined = joint || argc == 2 && string_view(argv[1]) == "--combined";
  bool predict = combined || argc == 2 && string_view(argv[1]) == "--predict";
  assert(argc == 1 || ddd || predict);
  struct Mapping {
    U digits, errors = 0;
    vector<pair<U, U>> runs;
    U size() const {
      return 3 + 16 + runs.size() * (7 + width(pow10(digits) - 1));
    }
  };
  vector<Mapping> maps;
  vector<array<U, 100>> counts(predict ? 100000 : 0);
  U zipCount = 0, sp = 0, telCount = 0, eleven = 0, primary = 0, paired = 0,
    pairedSP = 0;
  U zhist[100] = {}, thist[100] = {};
  vector<U> index(100000000), fc(32768), cc(10000000), zc(100000), pc(1000000);
  vector<BranchRow> jointBranches;
  vector<Rec> rows;
  rows.reserve(27601301);
  each([&](Row r) {
    if (r.status || (!joint && r.o != 1))
      return;
    if (r.o != 1) {
      jointBranches.push_back(
          {r.root, r.o, {r.date, r.flags, r.cnae, r.cep, r.a, r.b, r.extra}});
      r.flags ^= 32;
    } else {
      assert(!index[r.root]);
      rows.push_back({r.date, r.flags, r.cnae, r.cep, r.a, r.b, r.extra});
      index[r.root] = rows.size();
    }
    fc[r.flags]++;
    cc[r.cnae]++;
    if (r.cep) {
      zipCount++;
      sp += r.cep >= 1000000 && r.cep < 20000000;
      zhist[r.cep / 1000000]++;
    }
    if (r.phone(0) / 100000000 == 11)
      primary++;
    if (r.phone(0) && r.phone(1)) {
      paired++;
      pairedSP += r.phone(0) / 100000000 == r.phone(1) / 100000000;
    }
    for (int j = 0; j < 2; j++)
      if (r.phone(j)) {
        telCount++;
        U area = r.phone(j) / 100000000;
        eleven += area == 11;
        thist[area]++;
      }
    zc[r.cep / 1000]++;
    for (U i = 0; i < 2; i++)
      if (r.phone(i)) {
        if (predict) {
          pc[(r.phone(i) % 100000000) / 1000]++;
          if (r.cep && !(combined && i && r.phone(0)))
            counts[r.cep / 1000][r.phone(i) / 100000000]++;
        } else
          pc[r.phone(i) / 10000]++;
      }
  });
  assert(rows.size() == 27601301);
  printf("CEP %u SP %u phones %u DDD11 %u first11 %u both %u same %u\n",
         zipCount, sp, telCount, eleven, primary, paired, pairedSP);
  for (U j = 0; j < 100; j++)
    printf("hist %u %u %u\n", j, zhist[j], thist[j]);
  fflush(stdout);
  if (predict) {
    pc.resize(100000);
    for (U d = 5; d >= 2; d--) {
      Mapping m{d};
      U hits = 0, last = 0;
      for (U i = 0; i < counts.size(); i++) {
        auto &a = counts[i];
        auto it = max_element(a.begin(), a.end());
        hits += *it;
        if (*it && U(it - a.begin()) != last) {
          last = it - a.begin();
          m.runs.emplace_back(i, last);
        }
      }
      m.errors = telCount - hits - (combined ? pairedSP : 0);
      printf("predict digits %u hits %u missed %u runs %zu bits %u\n", d, hits,
             m.errors, m.runs.size(), m.size());
      maps.push_back(move(m));
      vector<array<U, 100>> next(counts.size() / 10);
      for (U i = 0; i < counts.size(); i++)
        for (U j = 0; j < 100; j++)
          next[i / 10][j] += counts[i][j];
      counts.swap(next);
    }
    fflush(stdout);
  }

  struct Dates {
    vector<U> centers;
    U bits = 0;
    uint64_t cost = 0;
    U size() const { return centers.empty() ? 0 : 14 + 16 * centers.size(); }
  };
  vector<Dates> choices;
  U presence = 0;
  if (joint) {
    assert(jointBranches.size() == 1350380);
    for (auto &b : jointBranches)
      presence += dateBits(b.data.date) + (b.data.phone(1)   ? 3
                                           : b.data.phone(0) ? 1
                                                             : 2);
  }
  if (combined) {
    for (auto &r : rows)
      presence += r.phone(1) ? 3 : r.phone(0) ? 1 : 2;
    for (U n : {50, 100, 200, 400, 500, 1000}) {
      vector<vector<unsigned short>> groups(n);
      for (U x = 0; x < index.size(); x++)
        if (index[x])
          groups[x / (100000000 / n)].push_back(rows[index[x] - 1].date);
      Dates d;
      array<U, 11> misses{};
      for (auto &g : groups) {
        U center = 0;
        if (!g.empty()) {
          auto mid = g.begin() + g.size() / 2;
          nth_element(g.begin(), mid, g.end());
          center = *mid;
          for (int day : g) {
            U delta = abs(day - int(center));
            for (U w = 5; w <= 10; w++)
              misses[w] += delta >= (1u << (w - 1));
          }
        }
        d.centers.push_back(center);
      }
      d.cost = UINT64_MAX;
      for (U w = 5; w <= 10; w++) {
        uint64_t cost = rows.size() * w + 16ULL * misses[w];
        if (cost < d.cost) {
          d.cost = cost;
          d.bits = w;
        }
      }
      choices.push_back(move(d));
    }
  } else
    choices.emplace_back();
  array<Models, 4> opts;
  opts[0] = candidates(fc, 15, 256);
  opts[1] = candidates(cc, 24, 2000);
  for (int k = 2; k < 4; k++) {
    auto &freq = k == 2 ? zc : pc;
    U maxD = k == 2 || predict ? 5 : 6;
    for (U d = maxD; d >= maxD - 4; d--) {
      U suffix = width(pow10((k == 2 || predict ? 8 : 10) - d) - 1);
      auto temp =
          candidates(freq, k == 2 || predict ? 27 : 34, 3400, d, suffix);
      if (!ddd || k == 2 || d == 2)
        for (auto &m : temp)
          opts[k].push_back(move(m));
      prune(opts[k]);
      if (d > maxD - 4) {
        vector<U> next(freq.size() / 10);
        for (U i = 0; i < freq.size(); i++)
          next[i / 10] += freq[i];
        freq.swap(next);
      }
    }
  }
  struct State {
    uint64_t cost = UINT64_MAX;
    array<U, 4> choice = {};
  };
  vector<State> dp(40961);
  dp[6].cost = 0;
  for (U k = 0; k < 4; k++) {
    auto &m = opts[k];
    prune(m);
    vector<State> next(dp.size());
    for (U i = 0; i < dp.size(); i++)
      if (dp[i].cost != UINT64_MAX) {
        for (U j = 0; j < m.size(); j++) {
          U size = i + m[j].size;
          if (size >= dp.size())
            break;
          auto cost = dp[i].cost + m[j].cost;
          if (cost < next[size].cost) {
            next[size] = dp[i];
            next[size].choice[k] = j;
            next[size].cost = cost;
          }
        }
      }
    dp.swap(next);
  }
  for (U budget : {1, 5, 2, 3, 4}) {
    if (joint && budget != 3)
      continue;
    if (!combined && (predict || ddd) && budget != 1 && budget != 5)
      continue;
    auto bestState =
        *min_element(dp.begin(), dp.begin() + budget * 8192 + 1,
                     [](auto &a, auto &b) { return a.cost < b.cost; });
    Mapping selected{};
    Dates dates;
    if (predict) {
      bestState = State{};
      for (auto &dt : choices)
        for (auto &m : maps) {
          if (m.size() + dt.size() >= budget * 8192)
            continue;
          auto choice = *min_element(
              dp.begin(), dp.begin() + budget * 8192 + 1 - m.size() - dt.size(),
              [](auto &a, auto &b) { return a.cost < b.cost; });
          if (choice.cost == UINT64_MAX)
            continue;
          choice.cost += telCount + 7 * m.errors + dt.cost + presence;
          if (choice.cost < bestState.cost) {
            bestState = choice;
            selected = m;
            dates = dt;
          }
        }
    }
    Dict dict;
    if (combined) {
      printf("date groups %zu width %u cost %llu presence %u errors %u\n",
             dates.centers.size(), dates.bits, (unsigned long long)dates.cost,
             presence, selected.errors);
      dict.put(dates.centers.size(), 10);
      dict.put(dates.bits, 4);
      for (U v : dates.centers)
        dict.put(v, 16);
    }
    if (predict) {
      printf("selected %u\n", selected.digits);
      dict.put(selected.digits, 3);
      dict.put(selected.runs.size(), 16);
      for (auto [i, v] : selected.runs) {
        dict.put(i, width(pow10(selected.digits) - 1));
        dict.put(v, 7);
      }
    }
    assert(bestState.cost != UINT64_MAX);
    printf("budget %u bits %llu", budget, (unsigned long long)bestState.cost);
    for (U k = 0; k < 4; k++) {
      auto &m = opts[k][bestState.choice[k]];
      printf(" [%u %zu %u]", m.digits, m.symbols.size(), m.size);
      if (k >= 2)
        dict.put(m.digits, 3);
      m.save(&dict);
    }
    U bytes = (dict.pos + 7) / 8;
    printf(" bytes %u\n", bytes);
    fflush(stdout);
    assert(bytes <= budget * 1024);
    string path = string(joint      ? "tmp/range-cep/joint-"
                         : combined ? "tmp/range-cep/combined-"
                         : predict  ? "tmp/range-cep/predict-"
                         : ddd      ? "tmp/range-cep/ddd-"
                                    : "tmp/range-cep/prefix-") +
                  to_string(budget);
    FILE *f = fopen((path + ".dict").c_str(), "wb");
    assert(f && fwrite(dict.data, 1, bytes, f) == bytes && !fclose(f));
    Dict input;
    f = fopen((path + ".dict").c_str(), "rb");
    assert(f && fread(input.data, 1, bytes, f) == bytes && !fclose(f));
    withCodec(input, bytes, combined, predict, ddd, fc, cc, zc, pc,
              [&](auto encode, auto verify, bool &relative, const auto &, U, U,
                  U &flagMask) {
                vector<unsigned char> lengths(index.size());
                uint64_t actual = 0;
                for (U x = 0; x < index.size(); x++)
                  if (index[x]) {
                    auto &r = rows[index[x] - 1];
                    Block b;
                    encode(b, r, x);
                    assert(b.pos < 256);
                    lengths[x] = b.pos;
                    actual += combined ? b.pos : b.pos - dateBits(r.date) - 2;
                  }
                if (joint) {
                  relative = false;
                  flagMask = 32;
                  actual += packBranches(jointBranches, encode, verify, false,
                                         true, true);
                  relative = true;
                  flagMask = 0;
                }
                assert(actual == bestState.cost);
                U best = UINT_MAX, N = 0, L = 0;
                for (U n = combined ? 320000 : 400000; n <= 750000; n += 1000) {
                  vector<U> s(n);
                  for (U i = 0; i < index.size(); i += n) {
                    U len = min<U>(n, index.size() - i);
                    for (U j = 0; j < len; j++)
                      s[j] += 1 + lengths[i + j];
                  }
                  U bytes = (*max_element(s.begin(), s.end()) + 7) / 8;
                  if (bytes <= 1024 && n * bytes < best) {
                    best = n * bytes;
                    N = n;
                    L = bytes;
                    printf("blocks %u %u %u\n", N, L, best);
                    fflush(stdout);
                  }
                }
                assert(N);
                if (!combined && budget != 1 && budget != 5)
                  return;
                f = fopen((path + ".bin").c_str(), "wb");
                assert(f);
                U verified = 0;
                for (U i = 0; i < N; i++) {
                  Block b;
                  for (U x = i; x < index.size(); x += N) {
                    b.put(!!index[x], 1);
                    if (index[x])
                      encode(b, rows[index[x] - 1], x);
                  }
                  U end = b.pos;
                  assert(end <= 8 * L);
                  b.pos = 0;
                  for (U x = i; x < index.size(); x += N) {
                    assert(b.get(1) == !!index[x]);
                    if (index[x]) {
                      verify(b, rows[index[x] - 1], x);
                      verified++;
                    }
                  }
                  assert(b.pos == end && fwrite(b.data, 1, L, f) == L);
                }
                assert(!fclose(f) && verified == rows.size());
                printf("%u OK\n", verified);
              });
  }
}
