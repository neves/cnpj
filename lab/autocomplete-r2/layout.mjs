export const partitionCount = 20_000;
export const packCount = 12;
export const widths = [69_000, 110_000];
export const headerSize = 4;
export const stride = widths[0] + widths[1];
export const origin = "https://r2.cnpj.dpdns.org";
export const prefix = "autocomplete-experiment";

export function monthPrefix(month) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new RangeError("Competência inválida. Use AAAA-MM.");
  }
  return `${prefix}/${month}/fixed-v1`;
}

export function packSize(pack) {
  return Math.ceil((partitionCount - pack) / packCount) * stride;
}

export function packName(pack) {
  return `${String(pack).padStart(2, "0")}.bin`;
}
