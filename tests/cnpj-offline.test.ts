import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  empacotarCnpj,
  instalarCnpj,
  criarClienteCnpjLocal,
} from "../lib/offline/offline";

function branches(active: boolean) {
  const data = Buffer.alloc(400004 + (active ? 2 : 4) * 3);
  for (let p = 0; p <= 100000; p++)
    data.writeUInt32LE(
      p === 0 ? 400004 : p === 100000 ? data.length : 400004 + (active ? 3 : 9),
      4 * p,
    );
  const records = active ? [3, 9999999] : [2, 3, 5, 9999999];
  records.forEach((value, i) => data.writeUIntLE(value, 400004 + i * 3, 3));
  return data;
}

test("offline package restores both indexes and rejects corrupted or mismatched inputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cnpj-offline-"));
  try {
    const bitmap = Buffer.alloc(12500000);
    bitmap[0] = 255;
    bitmap[1] = 1;
    bitmap[12499999] = 128;
    const active = Buffer.from(bitmap);
    active[0] = 1;
    const files: Record<string, Buffer> = {
      "cnpj.bitmap": bitmap,
      "cnpj-ativas.bitmap": active,
      "filiais.bin": branches(false),
      "filiais-ativas.bin": branches(true),
    };
    for (const [name, data] of Object.entries(files))
      await Bun.write(join(dir, name), data);
    const file = join(dir, "dados.cnpj"),
      dest = join(dir, "installed");
    await empacotarCnpj(dir, file);
    await instalarCnpj(file, dest);
    for (const [name, data] of Object.entries(files))
      expect(
        Buffer.from(await Bun.file(join(dest, name)).arrayBuffer()).equals(
          data,
        ),
      ).toBe(true);
    const all = criarClienteCnpjLocal(dest),
      on = criarClienteCnpjLocal(dest, true);
    expect(await all.exists("00000001")).toBe(true);
    expect(await on.exists("00000001")).toBe(false);
    expect(await on.exists("00000008")).toBe(true);
    expect(await all.exists("000000000002")).toBe(true);
    expect(await on.exists("000000000002")).toBe(false);
    expect(await on.exists("000000000003")).toBe(true);
    expect(await on.exists("999999999999")).toBe(true);
    expect(await on.exists("00000000000192")).toBe(false);
    await expect(instalarCnpj(file, dest)).rejects.toThrow();
    const bytes = await Bun.file(file).bytes();
    bytes[bytes.length - 1] ^= 1;
    await Bun.write(file, bytes);
    await expect(instalarCnpj(file, join(dir, "bad"))).rejects.toThrow();
    const badBranches = branches(true);
    badBranches.writeUIntLE(4, 400004, 3);
    await Bun.write(join(dir, "filiais-ativas.bin"), badBranches);
    await expect(empacotarCnpj(dir, file)).rejects.toThrow();
    await Bun.write(join(dir, "filiais-ativas.bin"), branches(true));
    active[1] |= 2;
    await Bun.write(join(dir, "cnpj-ativas.bitmap"), active);
    await expect(empacotarCnpj(dir, file)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 15000);
