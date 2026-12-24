import { phase, childUsage } from "../core/log.ts";
import { basename, resolve } from "node:path";
import { archiveTable } from "../core/inventory.ts";

export async function goodZip(path: string) {
  if (!(await Bun.file(path).exists())) return false;
  const end = phase("zip.crc", {
    archive: basename(path),
    bytes: Bun.file(path).size,
  });
  const child = Bun.spawn(["unzip", "-tqq", path], {
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode = await child.exited;
  end({ exitCode, ...childUsage(child.resourceUsage()) }, exitCode !== 0);
  return exitCode === 0;
}

// Two independent CRC scans, stopping the queue on the first fatal error.
// Drain the other in-flight scan before releasing the monthly lock.
export async function checkZips(
  names: string[],
  check: (name: string) => Promise<void>,
) {
  const queue = [...new Set(names)];
  async function worker() {
    while (queue.length) {
      try {
        await check(queue.shift()!);
      } catch (error) {
        queue.length = 0;
        throw error;
      }
    }
  }
  const results = await Promise.allSettled([worker(), worker()]);
  for (const result of results)
    if (result.status === "rejected") throw result.reason;
}

export async function discover(dir: string) {
  const names = [...new Bun.Glob("*.[zZ][iI][pP]").scanSync(dir)].sort();
  if (!names.length) throw new Error("No ZIP members found in " + dir);
  const members = new Map<string, ArchiveMember[]>();
  await checkZips(names, async (name) => {
    members.set(name, await listArchive(resolve(dir, name)));
  });
  // Preserve the CSV order independently of which worker finished first.
  return names.flatMap((archive) => {
    const table = archiveTable(archive);
    const path = resolve(dir, archive);
    return members
      .get(archive)!
      .map((member) => ({ archive, path, table, ...member }));
  });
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

export async function listArchive(path: string): Promise<ArchiveMember[]> {
  if (!(await goodZip(path)))
    throw new Error("ZIP integrity check failed: " + path);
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
    row.push(field.endsWith("\0") ? field.replace(/\0+$/, "") : field);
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
