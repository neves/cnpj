import { resolve } from "node:path";
import { archiveTable } from "./cnpj-inventory.ts";

export function discover(dir: string) {
  const jobs = [];
  for (const archive of [
    ...new Bun.Glob("*.[zZ][iI][pP]").scanSync(dir),
  ].sort()) {
    const table = archiveTable(archive);
    const path = resolve(dir, archive);
    for (const { id, member, size, crc } of listArchive(path))
      jobs.push({ archive, path, table, id, member, size, crc });
  }
  if (!jobs.length) throw new Error("No ZIP members found in " + dir);
  return jobs;
}

export type ArchiveMember = {
  id: number;
  member: string;
  size: number;
  crc: number;
};

function command(args: string[]) {
  const result = Bun.spawnSync(args);
  if (result.exitCode !== 0)
    throw new Error(
      result.stderr.toString() || `Command failed: ${args.join(" ")}`,
    );
  return result.stdout.toString();
}

export function listArchive(path: string): ArchiveMember[] {
  command(["unzip", "-tqq", path]);
  const names = command(["unzip", "-Z1", path]).trimEnd().split("\n");
  const listing = command(["unzip", "-v", path]);
  const members = listing.split(/\r?\n/).flatMap((line) => {
    const columns = line.trim().split(/\s+/);
    if (
      columns.length < 8 ||
      !/^\d+$/.test(columns[0]) ||
      !/^\d+%$/.test(columns[3]) ||
      !/^[\da-f]{8}$/i.test(columns[6])
    )
      return [];
    const member = columns.slice(7).join(" ");
    return [
      {
        member,
        size: Number(columns[0]),
        crc: Number.parseInt(columns[6], 16),
      },
    ];
  });
  const files = names
    .map((member, id) => ({ member, id }))
    .filter(({ member }) => member && !member.endsWith("/"));
  if (files.length !== members.length)
    throw new Error(`ZIP directory and metadata differ in ${path}`);
  return files.map(({ member, id }) => {
    const metadata = members.find((item) => item.member === member);
    if (!metadata) throw new Error(`Missing ZIP metadata for ${member}`);
    return { id, member, size: metadata.size, crc: metadata.crc };
  });
}

export async function* csvBatches(
  path: string,
  member: string,
  startOffset: number,
  batchSize: number,
  expectedWidth?: number,
): AsyncGenerator<[number, string[][]]> {
  const proc = Bun.spawn(["unzip", "-p", path, member], {
    stdout: "pipe",
    stderr: "inherit",
  });
  let offset = 0;
  let skipped = 0;
  let quoted = false;
  let quotePending = false;
  let atFieldStart = true;
  let field = "";
  let row: string[] = [];
  let batch: string[][] = [];
  const finishField = () => {
    row.push(field);
    field = "";
    atFieldStart = true;
  };
  const finishRow = () => {
    finishField();
    if (expectedWidth !== undefined && row.length !== expectedWidth)
      throw new Error(`Expected ${expectedWidth} fields, got ${row.length}`);
    batch.push(row);
    row = [];
  };
  try {
    for await (const chunk of proc.stdout) {
      const text = Buffer.from(chunk).toString("latin1");
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        offset++;
        if (skipped < startOffset) {
          skipped++;
          continue;
        }
        if (quoted) {
          if (quotePending) {
            quotePending = false;
            if (c === '"') {
              field += '"';
              continue;
            }
            quoted = false;
          } else if (c === '"') {
            quotePending = true;
            continue;
          } else {
            field += c;
            continue;
          }
        }
        if (atFieldStart && c === '"') {
          quoted = true;
          atFieldStart = false;
          continue;
        }
        if (c === ";") {
          finishField();
          continue;
        }
        if (c === "\n") {
          if (field.endsWith("\r")) field = field.slice(0, -1);
          finishRow();
          if (batch.length >= batchSize) {
            yield [offset, batch];
            batch = [];
          }
          continue;
        }
        field += c;
        atFieldStart = false;
      }
    }
    if ((await proc.exited) !== 0)
      throw new Error(`Cannot extract ${member} from ${path}`);
    if (skipped !== startOffset)
      throw new Error(`Checkpoint beyond end of ${member}`);
    if (quotePending) {
      quotePending = false;
      quoted = false;
    }
    if (quoted) throw new Error(`Unclosed CSV quote in ${member}`);
    if (field.length || row.length || !atFieldStart) finishRow();
    if (batch.length) yield [offset, batch];
  } finally {
    if (proc.exitCode === null) proc.kill();
    await proc.exited;
  }
}
