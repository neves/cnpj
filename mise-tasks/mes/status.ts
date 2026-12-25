#!/usr/bin/env bun
//MISE description="Consulta o progresso da competência e indica o próximo passo, sem alterar dados"
//USAGE arg "<mes>" help="Competência no formato YYYY-MM"
import { startTask, event } from "../../lib/core/log.ts";
import { Database } from "bun:sqlite";
import { join, resolve } from "node:path";
import { layouts } from "../../lib/core/layout.ts";
import { archiveTable } from "../../lib/core/inventory.ts";
import {
  type ValidationReceipt,
  type DiffReceipt,
  readJson,
  diffSignature,
  previousMonth,
  snapshotFiles,
  snapshotStamp,
  stamp,
} from "../../lib/core/month.ts";
startTask("mes:status", Bun.argv[2]);

const root = resolve(import.meta.dir, "../..");
const sqlite = join(root, "data/sqlite");
const tables = Object.keys(layouts);
const exists = (path: string) => Bun.file(path).exists();
const state = (month: string, suffix: string) =>
  join(sqlite, ".monthly", month + "." + suffix);

async function snapshot(month: string) {
  const dir = join(sqlite, month);
  const files = snapshotFiles(dir);
  const present = (await Promise.all(files.map(exists))).filter(Boolean).length;
  const packed = await exists(
    join(sqlite, "compressed", month, "_cnpj_import.sqlite.zst"),
  );
  const importing = await exists(state(month, "importing"));
  const ledger = join(dir, "_cnpj_import.sqlite");
  let version = 0;
  let imported = false;
  let numericOnly = false;
  let wrongPartition = false;
  const archives = new Set<string>();
  if (await exists(ledger)) {
    using db = new Database(ledger, { readonly: true });
    numericOnly = !!db.query(
      "SELECT 1 FROM sqlite_schema WHERE name='_cnpj_numeric_excluded'",
    ).get();
    const rows = db
      .query<{ archive: string; member: string; complete: number }, []>(
        "SELECT archive, member, done=1 AND offset=size AS complete FROM _cnpj_import",
      )
      .all();
    const categories = new Set(rows.map((row) => archiveTable(row.archive)));
    for (const row of rows) archives.add(row.archive.toLowerCase());
    imported =
      categories.size === tables.length &&
      rows.every((row) => row.complete === 1);
    wrongPartition =
      month === "2024-12" &&
      rows.some(
        (row) =>
          row.archive.toLowerCase() === "estabelecimentos3.zip" &&
          row.member?.includes("D41012"),
      );
    if (
      db.query("SELECT 1 FROM sqlite_schema WHERE name='_cnpj_transform'").get()
    )
      version = db
        .query<{ v: number }, []>(
          "SELECT COALESCE(MAX(version),0) v FROM _cnpj_transform",
        )
        .get()!.v;
  }
  const signature = present === files.length ? await snapshotStamp(dir) : null;
  const saved = await readJson<ValidationReceipt>(
    state(month, "validated.json"),
  );
  const validated =
    !!signature &&
    !!saved &&
    !importing &&
    Bun.deepEquals(saved.database, signature);
  const cleanup = validated && Object.keys(saved.zips ?? {}).length > 0;
  function describe() {
    if (wrongPartition) return "partição de outubro no manifesto";
    if (!present) return packed ? "compactada" : "ausente";
    if (!signature) return "arquivos incompletos";
    if (!imported) return "importação incompleta";
    if (version < 8 || !numericOnly) return "transformação pendente";
    return "importada";
  }
  return {
    dir,
    files,
    present,
    packed,
    importing,
    version,
    label: describe(),
    ready: !!signature && imported && version >= 8 && numericOnly && !wrongPartition,
    archives,
    signature,
    validated,
    cleanup,
    wrongPartition,
  };
}

type Snapshot = Awaited<ReturnType<typeof snapshot>>;

async function progress(month: string, old: Snapshot, current: Snapshot) {
  const target = join(current.dir, "diff.sqlite");
  if (!(await exists(target))) return { label: "ausente", done: false };
  using db = new Database(target, { readonly: true });
  if (!db.query("SELECT 1 FROM sqlite_schema LIMIT 1").get())
    return { label: "arquivo vazio", done: false };
  const prev = previousMonth(month);
  if (
    !db
      .query("SELECT 1 FROM competencias WHERE anterior=? AND atual=?")
      .get(prev, month)
  )
    return { label: "competências divergentes", blocked: true };
  const completed = new Set(
    db
      .query<{ tabela: string }, []>("SELECT tabela FROM diff_progresso")
      .all()
      .map((row) => row.tabela),
  );
  const count = tables.filter((table) => completed.has(table)).length;
  const done = count === tables.length;
  const label = `${done ? "concluído" : "parcial"} (${count}/${tables.length} tabelas)`;
  if (!old.signature || !current.signature)
    return { label: label + ", origens indisponíveis", done };
  const signature = await diffSignature(prev, month, [
    ...old.files,
    ...current.files,
  ]);
  const saved = await readJson<DiffReceipt>(state(month, "diff.json"));
  if (
    !db.query("SELECT 1 FROM diff_origem WHERE assinatura=?").get(signature) ||
    (saved &&
      !Bun.deepEquals(saved.sources, [old.signature, current.signature]))
  )
    return { label: label + ", origens alteradas", blocked: true };
  const validated = done && Bun.deepEquals(saved?.diff, await stamp(target));
  return {
    label:
      label + (validated ? ", validado" : ", sem validação mensal vigente"),
    done,
    validated,
  };
}

async function status(month: string) {
  const prev = previousMonth(month);
  const current = await snapshot(month);
  const old = await snapshot(prev);
  const diff = await progress(month, old, current).catch((error: unknown) => ({
    label:
      "erro de leitura de diff.sqlite ou do recibo (" +
      (error instanceof Error ? error.message : String(error)) +
      ")",
    blocked: true,
    done: false,
    validated: false,
  }));
  const zips = [
    ...new Bun.Glob("tmp/zips/" + month + "/*.[zZ][iI][pP]").scanSync(root),
  ];
  const hashes = (
    await Promise.all(
      tables.map((t) =>
        exists(join(current.dir, ".diff-index", t + ".sqlite")),
      ),
    )
  ).filter(Boolean).length;
  const socios = join(current.dir, "socios.sqlite");
  let index = false;
  if (await exists(socios)) {
    using db = new Database(socios, { readonly: true });
    index = !!db
      .query(
        "SELECT 1 FROM sqlite_schema WHERE type='index' AND name='idx_socios_cnpj_basico'",
      )
      .get();
  }
  event("snapshot.status", {
    archives: zips.length,
    base: current.label,
    diff: diff.label,
  });
  console.log("Competência " + month);
  console.log("ZIPs locais:", zips.length, "(sem conferir CRC)");
  console.log("Base:", current.label);
  console.log(
    "Transformação:",
    current.version ? "v" + current.version : "sem registro",
  );
  console.log("Índice SQL de sócios:", index ? "presente" : "ausente");
  console.log("Arquivos de hash:", hashes + "/" + tables.length);
  console.log(
    "Bitmap:",
    (await exists(join(current.dir, "cnpj.bitmap"))) ? "presente" : "ausente",
  );
  console.log(
    "Validação mensal:",
    current.importing
      ? "carga em andamento ou interrompida"
      : current.validated
        ? "confirmada"
        : "sem registro vigente",
  );
  console.log("Base anterior (" + prev + "):", old.label);
  console.log("Diff:", diff.label);
  console.log(
    "Compactação local:",
    current.packed ? "presente" : "ausente (opcional)",
  );

  function next() {
    if (current.wrongPartition || old.wrongPartition)
      return "Revise a base de 2024-12. O manifesto registra Estabelecimentos3.zip de outubro (D41012). A ausência dessa partição em dezembro é intencional.";
    if (current.packed && !current.present)
      return "Competência arquivada. Restaure a base antes de usá-la novamente.";
    if (diff.blocked)
      return "Confira as origens e preserve o diff existente antes de gerar outro.";
    if (diff.done && !old.signature)
      return "Diff concluído. A base anterior está indisponível para reconferir as origens.";
    if (old.packed && !old.present)
      return "Restaure a base de " + prev + " antes de comparar.";
    if (current.ready && old.ready) {
      if (!Bun.deepEquals(current.archives, old.archives))
        return "Confira os ZIPs das duas bases. Os manifestos têm coberturas diferentes.";
      const pending = [current, old].some(
        (base) => base.importing || base.cleanup,
      );
      if (!pending) {
        if (diff.done && (diff.validated || !current.validated))
          return "Diff concluído. Não há comparação pendente.";
        if (!current.validated)
          return (
            "mise run mes:comparar " + month + " (após validar a carga manual)"
          );
      }
    }
    if (month === "2024-12" || prev === "2024-12")
      return "Confira a exceção de dezembro de 2024 no README antes de importar. Não inclua Estabelecimentos3.zip de outubro (D41012).";
    return (
      "mise run mes:processar " +
      month +
      " (remove os ZIPs usados após validar o diff)"
    );
  }
  console.log("\nPróximo passo:", next());
}

try {
  const args = Bun.argv.slice(2);
  if (args.length !== 1) throw new Error("Uso: mise run mes:status YYYY-MM");
  await status(args[0]);
} catch (error) {
  console.error(
    "Não foi possível consultar a competência:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
}
