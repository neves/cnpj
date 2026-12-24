export function validate(id) {
  if (!/^\d{8}[A-Z0-9]{4}\d\d$/.test(id)) throw TypeError();
  for (let i = 12; i < 14; i++) {
    let sum = 0;
    for (let j = i; j--;)
      sum += (id.charCodeAt(j) - 48) * (2 + ((i - j - 1) % 8));
    if (((sum * 10) % 11) % 10 !== +id[i]) return false;
  }
  return id.slice(8, 12) !== "0000";
}
