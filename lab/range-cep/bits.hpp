#pragma once
#include "format.hpp"
struct Block {
  unsigned char data[1024] = {};
  U pos = 0;
  void put(U v, U n) {
    assert(pos + n <= 8192 && (n == 32 || v < (1u << n)));
    while (n--) {
      data[pos / 8] |= ((v >> n) & 1) << (pos % 8);
      pos++;
    }
  }
  U get(U n) {
    assert(pos + n <= 8192);
    U v = 0;
    while (n--) {
      v = v * 2 + ((data[pos / 8] >> (pos % 8)) & 1);
      pos++;
    }
    return v;
  }
  void putDate(U day) {
    U code = dateCode(day);
    put(code, 15);
    if (code == escapeDate)
      put(day, 16);
  }
  U getDate() {
    U code = get(15);
    if (code == escapeDate)
      return get(16);
    return code == nullDate ? missingDate : epoch1945 + code;
  }
};
