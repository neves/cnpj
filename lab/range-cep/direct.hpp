#pragma once
#include "format.hpp"
// As ordens do autocomplete são interpretadas em base 36.
U shortOrder(U o) {
  U decimal = (o / 36) * 10 + o % 36;
  return o % 36 < 10 && decimal >= 2 && decimal <= 32 ? decimal - 2 : 31;
}
U directBits(const Row &r) {
  return rowDateBits(r) + 15 + 24 + 1 + 10 * !!r.status + 27 + 2 +
         34 * !!r.phone(0) + 34 * !!r.phone(1);
}
U orderBits(U o) { return shortOrder(o) == 31 ? 26 : 5; }
