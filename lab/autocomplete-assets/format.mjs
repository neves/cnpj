// Solução experimental para a competência 2026-12.
export const files = 20000, bitmapBytes = 625;
export function key(id) {
  const root = +id.slice(0, 8), order = parseInt(id.slice(8, 12), 36);
  return [(root + 7919 * (order - 1)) % files, Math.floor(root / files), order];
}
export function digits(body) {
  for (let i = 12; i < 14; i++) {
    let sum = 0;
    for (let j = i; j--;) {
      sum += (body.charCodeAt(j) - 48) * (2 + (i - 1 - j) % 8);
    }
    body += sum * 10 % 11 % 10;
  }
  return body;
}
export function prefix(id) {
  return id.slice(0, 2) + "." + id.slice(2, 5) + "." + id.slice(5, 8) + " ";
}
export const epoch = Date.UTC(1891, 9, 23), day = 86400000;
