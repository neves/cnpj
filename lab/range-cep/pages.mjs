// One independent HTTP 206 body, starting at the first of two 512-byte pages.
export function payload(bytes) {
  const skip = bytes[0] + 256 * bytes[1];
  if (bytes.length !== 1024 || skip > 510) throw RangeError();
  return bytes.copyWithin(512, 514).subarray(2 + skip, 1022);
}
