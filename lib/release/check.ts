import { Database } from "bun:sqlite";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  statfsSync,
  statSync,
} from "node:fs";
import { basename, join } from "node:path";
import { event, phase, startTask } from "../core/log.ts";
import { quickCheck } from "../core/snapshot.ts";

const MiB = 1024 ** 2;
const signature = (path: string) => {
  const s = statSync(path, { bigint: true });
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
};

// Only the serial lane can make a copy. Take a SQLite read lock first and
// never copy a database that depends on a sidecar for its committed state.
function copyForCheck(db: Database, path: string, bytes: number, dir: string) {
  db.exec("BEGIN; SELECT name FROM sqlite_schema LIMIT 1");
  if (
    db.query("PRAGMA journal_mode").values()[0][0] === "wal" ||
    ["-journal", "-wal", "-shm"].some((suffix) => existsSync(path + suffix))
  )
    return false;
  const before = signature(path);
  const end = phase("sqlite.copy", { bytes, table: basename(path, ".sqlite") });
  try {
    copyFileSync(path, join(dir, "check.sqlite"));
  } catch {
    end({ fallback: true }, true);
    return false;
  }
  if (signature(path) !== before)
    throw new Error("Database changed while copying: " + path);
  end();
  return true;
}

export function checkFile(path: string, ramMiB = 0) {
  const table = basename(path, ".sqlite");
  const bytes = statSync(path).size;
  const end = phase("sqlite.quick_check", { table, bytes });
  using db = new Database(path, { readonly: true });
  let dir: string | undefined;
  if (bytes >= 64 * MiB && bytes <= ramMiB * MiB) {
    try {
      const fs = statfsSync("/dev/shm");
      if (fs.type === 0x01021994 && fs.bavail * fs.bsize > bytes + 64 * MiB)
        dir = mkdtempSync("/dev/shm/cnpj-check-");
    } catch {
      event("sqlite.copy.unavailable", { table });
    }
  }
  try {
    if (dir && copyForCheck(db, path, bytes, dir)) {
      using copy = new Database(join(dir, "check.sqlite"), { readonly: true });
      quickCheck(copy, path);
      end({ storage: "tmpfs" });
    } else {
      quickCheck(db, path);
      end({ storage: "source" });
    }
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  startTask("base:integridade:arquivo");
  checkFile(Bun.argv[2]);
}
