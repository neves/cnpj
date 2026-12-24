import { crc32 } from "node:zlib";
import type { BunFile } from "bun";

async function bytes(file: BunFile, start: number, length: number) {
  if (start < 0 || start + length > file.size)
    throw new Error("Truncated ZIP structure");
  return Buffer.from(await file.slice(start, start + length).arrayBuffer());
}

function uint64(buf: Buffer, pos: number) {
  const value = Number(buf.readBigUInt64LE(pos));
  if (!Number.isSafeInteger(value))
    throw new Error("ZIP offset exceeds safe integer range");
  return value;
}

const cp437 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

export async function zipMembers(path: string) {
  const file = Bun.file(path);
  const tailStart = Math.max(0, file.size - 22 - 65535);
  const tail = await bytes(file, tailStart, file.size - tailStart);
  let end = tail.length - 22;
  while (
    end >= 0 &&
    (tail.readUInt32LE(end) !== 0x06054b50 ||
      end + 22 + tail.readUInt16LE(end + 20) !== tail.length)
  )
    end--;
  if (end < 0) throw new Error("Missing ZIP directory");
  if (tail.readUInt32LE(end + 4) !== 0)
    throw new Error("Multi-disk ZIP is unsupported");
  let count = tail.readUInt16LE(end + 10);
  let length = tail.readUInt32LE(end + 12);
  let start = tail.readUInt32LE(end + 16);
  if (count === 0xffff || length === 0xffffffff || start === 0xffffffff) {
    const locator = await bytes(file, tailStart + end - 20, 20);
    if (
      locator.readUInt32LE(0) !== 0x07064b50 ||
      locator.readUInt32LE(16) !== 1
    )
      throw new Error("Invalid ZIP64 locator");
    const record = await bytes(file, uint64(locator, 8), 56);
    if (
      record.readUInt32LE(0) !== 0x06064b50 ||
      record.readBigUInt64LE(16) !== 0n
    )
      throw new Error("Invalid ZIP64 directory");
    count = uint64(record, 32);
    length = uint64(record, 40);
    start = uint64(record, 48);
  }
  const directory = await bytes(file, start, length);
  const members = [];
  let pos = 0;
  for (let id = 0; id < count; id++) {
    const h = directory.subarray(pos);
    if (h.readUInt32LE(0) !== 0x02014b50)
      throw new Error("Invalid ZIP central header");
    const flags = h.readUInt16LE(8);
    const method = h.readUInt16LE(10);
    const crc = h.readUInt32LE(16);
    let compressed = h.readUInt32LE(20),
      size = h.readUInt32LE(24),
      local = h.readUInt32LE(42);
    const nameEnd = 46 + h.readUInt16LE(28);
    const extraEnd = nameEnd + h.readUInt16LE(30);
    pos += extraEnd + h.readUInt16LE(32);
    if (pos > directory.length) throw new Error("Truncated ZIP entry");
    const name = h.subarray(46, nameEnd);
    const member =
      flags & 0x800
        ? new TextDecoder("utf-8", { fatal: true }).decode(name)
        : name
            .toString("latin1")
            .replace(/[\u0080-\u00ff]/g, (c) => cp437[c.charCodeAt(0) - 128]);
    if (member.endsWith("/")) continue;
    if (flags & 1 || (method !== 0 && method !== 8))
      throw new Error("Expected a stored or deflated, unencrypted ZIP member");
    if ([size, compressed, local].includes(0xffffffff)) {
      let extra = h.subarray(nameEnd, extraEnd);
      while (extra.length && extra.readUInt16LE(0) !== 1)
        extra = extra.subarray(4 + extra.readUInt16LE(2));
      const data = extra.subarray(4, 4 + extra.readUInt16LE(2));
      let p = 0;
      if (size === 0xffffffff) {
        size = uint64(data, p);
        p += 8;
      }
      if (compressed === 0xffffffff) {
        compressed = uint64(data, p);
        p += 8;
      }
      if (local === 0xffffffff) local = uint64(data, p);
    }
    const header = await bytes(file, local, 30);
    if (
      header.readUInt32LE(0) !== 0x04034b50 ||
      header.readUInt16LE(8) !== method
    )
      throw new Error("Invalid ZIP local header");
    const dataStart =
      local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (dataStart + compressed > start) throw new Error("Truncated ZIP member");
    members.push({
      id,
      member,
      size,
      crc,
      method,
      dataStart,
      compressed,
      path,
    });
  }
  return members;
}

type Member = Awaited<ReturnType<typeof zipMembers>>[number];

export async function* memberText(job: Member, offset: number) {
  const compressed = Bun.file(job.path)
    .slice(job.dataStart, job.dataStart + job.compressed)
    .stream();
  const stream =
    job.method === 8
      ? compressed.pipeThrough(new DecompressionStream("deflate-raw"))
      : compressed;
  let seen = 0,
    crc = 0;
  for await (const chunk of stream) {
    crc = crc32(chunk, crc);
    const skip = Math.max(0, offset - seen);
    seen += chunk.length;
    if (seen > job.size) throw new Error("ZIP member exceeds declared size");
    if (skip < chunk.length)
      yield Buffer.from(
        chunk.buffer,
        chunk.byteOffset + skip,
        chunk.length - skip,
      ).toString("latin1");
  }
  if (seen !== job.size || crc !== job.crc)
    throw new Error("ZIP member size or CRC mismatch");
}
