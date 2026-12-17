import { phase, event } from "./cnpj-log.ts";
import { Database } from "bun:sqlite";
import { resolve } from "node:path";

import { prepareHashes } from "./cnpj-hash.ts";
export { archiveTable } from "./cnpj-inventory.ts";
import { defaultSnapshot, openSnapshot } from "./cnpj-snapshot.ts";
import { layouts, storageValues } from "./cnpj-layout.ts";
import { transformFiles } from "./cnpj-transform.ts";
export { layouts } from "./cnpj-layout.ts";

export type Member = {
  archive: string;
  table: keyof typeof layouts;
  path: string;
  member: string;
  id: number;
  size: number;
  crc: number;
};
type Checkpoint = Member & { offset: number; rows: number; done: number };
export type Batch = [end: number, rows: string[][]];
type Reader<J> = (
  job: J,
  offset: number,
  width: number,
) => AsyncIterable<Batch>;

async function importMember<J extends Member>(
  db: Database,
  job: J,
  label: string,
  batches: Reader<J>,
) {
  const { archive, table, id, member, size } = job;
  const state = db
    .query<Checkpoint, [string, number]>(
      "SELECT * FROM _cnpj_import WHERE archive=? AND id=?",
    )
    .get(archive, id)!;
  if (state.done) {
    event("archive.skip", { archive, table, count: state.rows });
    console.log(
      `${label} already complete | ${state.rows.toLocaleString()} rows`,
    );
    return;
  }
  const finish = phase("archive.import", {
    archive,
    table,
    bytes: size - state.offset,
    offset: state.offset,
  });
  const width = layouts[table].split(" ").length;
  const insert = db.query(
    `INSERT INTO ${table} VALUES (${storageValues(table, true)})`,
  );
  const save = db.query(
    "UPDATE _cnpj_import SET offset=?, rows=?, done=? WHERE archive=? AND id=? AND offset=? AND done=0",
  );
  let offset = state.offset,
    count = state.rows;
  const commit = db.transaction(
    (end: number, rows: string[][], done: boolean) => {
      if (
        save.run(end, count + rows.length, Number(done), archive, id, offset)
          .changes !== 1
      )
        throw new Error(
          "Checkpoint advanced in another importer. Rerun to resume.",
        );
      for (const row of rows) insert.run(...row);
    },
  );
  console.log(
    `${label} starting at ${count.toLocaleString()} rows | ${offset.toLocaleString()} / ${size.toLocaleString()} bytes`,
  );
  let lastReport = Date.now();
  try {
    for await (const [end, rows] of batches(job, offset, width)) {
      commit.immediate(end, rows, false);
      offset = end;
      count += rows.length;
      if (Date.now() - lastReport >= 5000) {
        console.log(
          `${label} ${((100 * offset) / size).toFixed(1)}% | ${count.toLocaleString()} rows committed`,
        );
        lastReport = Date.now();
      }
    }
    if (offset !== size) throw new Error("Incomplete CSV stream");
    commit.immediate(size, [], true);
    finish({ rows: count - state.rows });
    console.log(`${label} complete | ${count.toLocaleString()} rows`);
  } catch (err) {
    throw new Error(
      `${archive}/${member} stopped after ${count} committed rows: ${err instanceof Error ? err.message : err}`,
      { cause: err },
    );
  }
}

export async function runImport<J extends Member>(
  discover: (dir: string) => J[] | Promise<J[]>,
  batches: Reader<J>,
) {
  const args = Bun.argv.slice(2);
  if (args.includes("--help")) {
    console.log(
      `Usage: bun ${Bun.main} [archive-directory] [snapshot-directory]`,
    );
    return;
  }
  if (args.length > 2)
    throw new Error("Expected at most two arguments. See --help.");
  const dir = resolve(args[0] ?? "/mnt/ssd/receita-2023-06");
  const out = resolve(args[1] ?? defaultSnapshot(dir));
  const jobs = await discover(dir);
  const db = await openSnapshot(out, Object.keys(layouts), true);
  try {
    db.run("PRAGMA busy_timeout=5000");
    db.run("PRAGMA synchronous=FULL");
    const schema = await Bun.file(
      new URL("./cnpj-schema.sql", import.meta.url),
    ).text();
    db.transaction(() => {
      db.exec(schema);
      const recorded = db
        .query<Checkpoint, []>("SELECT * FROM _cnpj_import")
        .all();
      if (recorded.length && recorded.length !== jobs.length)
        throw new Error("Archive inventory changed. Use a separate snapshot.");
      for (const old of recorded) {
        if (
          !jobs.some(
            (j) =>
              j.archive === old.archive &&
              j.id === old.id &&
              j.member === old.member &&
              j.crc === old.crc &&
              j.size === old.size,
          )
        )
          throw new Error(
            `Source missing or changed: ${old.archive}/${old.member}. Use a separate database for another snapshot.`,
          );
      }
      const add = db.query(
        "INSERT OR IGNORE INTO _cnpj_import (archive,id,member,size,crc) VALUES (?,?,?,?,?)",
      );
      for (const j of jobs) add.run(j.archive, j.id, j.member, j.size, j.crc);
    }).immediate();
    for (const [i, j] of jobs.entries()) {
      await importMember(
        db,
        j,
        `[${i + 1}/${jobs.length}] ${j.archive}/${j.member}`,
        batches,
      );
    }
    const { rows } = db
      .query<{ rows: number }, []>("SELECT SUM(rows) AS rows FROM _cnpj_import")
      .get()!;
    console.log(
      `Imported ${jobs.length} files, ${rows.toLocaleString()} rows: ${out}`,
    );
  } finally {
    db.close();
  }
  const transform = await transformFiles(out);
  console.log(
    `Transformed snapshot | ${transform.converted} tables converted | ${transform.removed} duplicate companies removed | ${transform.establishmentsRemoved} duplicate establishments removed`,
  );
  await prepareHashes(out);
}
