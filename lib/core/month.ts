import { stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { layouts } from "./layout.ts";
import { manifest } from "./snapshot.ts";

type FileStamps = Record<string, number[]>;
export type ValidationReceipt = { database: FileStamps; zips: FileStamps; order0001?: true };
export type DiffReceipt = { sources: FileStamps[]; diff: number[] };

export async function readJson<T>(path: string): Promise<T | null> {
  const file = Bun.file(path);
  return (await file.exists()) ? file.json() : null;
}

export function previousMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month === "0000-01")
    throw new Error("Competência inválida: " + month);
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCDate(0);
  return date.toISOString().slice(0, 7);
}

export function snapshotFiles(dir: string) {
  return [...Object.keys(layouts), manifest]
    .sort()
    .map((table) => join(dir, table + ".sqlite"));
}

export async function stamp(path: string) {
  const s = await stat(path);
  return [s.dev, s.ino, s.size, Math.round(s.mtimeMs * 1_000_000)];
}

export async function snapshotStamp(dir: string) {
  return Object.fromEntries(
    await Promise.all(
      snapshotFiles(dir).map(
        async (p) => [basename(p), await stamp(p)] as const,
      ),
    ),
  );
}

export async function diffSignature(
  previous: string,
  current: string,
  sources: string[],
) {
  const identity = [];
  for (const path of sources) {
    const file = await stat(path, { bigint: true });
    identity.push([path, String(file.size), String(file.mtimeNs)]);
  }
  return JSON.stringify(["numeric-cnpj-v1", previous, current, identity]);
}
