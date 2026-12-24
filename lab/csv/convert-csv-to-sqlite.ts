#!/usr/bin/env bun

import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { Database } from "bun:sqlite";
import { detectLayout, type Layout, listFiles, parseArgs, parseCsvLine, readLines, type CliOptions } from "./lib";

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function createInsertStatement(db: Database, layout: Layout) {
  const tableName = quoteIdentifier(layout.type);
  const columnsWithType = layout.columns.map((column) => `${quoteIdentifier(column)} TEXT`).join(", ");
  db.run(`CREATE TABLE IF NOT EXISTS ${tableName} (${columnsWithType})`);

  const columnList = layout.columns.map((column) => quoteIdentifier(column)).join(", ");
  const placeholders = layout.columns.map(() => "?").join(", ");
  return db.prepare(`INSERT INTO ${tableName} (${columnList}) VALUES (${placeholders})`);
}

async function convertFile(
  filePath: string,
  layout: Layout,
  options: CliOptions,
  insertRow: (fields: string[]) => void,
): Promise<{ lines: number }> {
  let lineNumber = 0;
  let converted = 0;

  for await (const line of readLines(filePath, options.encoding)) {
    lineNumber += 1;

    if (line.length === 0) {
      continue;
    }

    const fields = parseCsvLine(line);
    if (fields.length !== layout.columns.length) {
      throw new Error(
        [
          `Arquivo ${basename(filePath)} com numero de colunas inesperado`,
          `layout=${layout.type}`,
          `linha=${lineNumber}`,
          `esperado=${layout.columns.length}`,
          `recebido=${fields.length}`,
        ].join(" | "),
      );
    }

    insertRow(fields);
    converted += 1;

    if (options.maxLines !== undefined && converted >= options.maxLines) {
      break;
    }
  }

  return {
    lines: converted,
  };
}

async function convertCategory(
  filePaths: string[],
  layout: Layout,
  options: CliOptions,
): Promise<{ files: number; lines: number; output: string }> {
  const outputPath = join(options.inputDir, `${layout.type}.sqlite`);
  await rm(outputPath, { force: true });

  const db = new Database(outputPath);
  let convertedFiles = 0;
  let convertedLines = 0;

  try {
    const insert = createInsertStatement(db, layout);
    db.run("BEGIN");

    try {
      for (const filePath of filePaths) {
        console.log(filePath);
        const result = await convertFile(filePath, layout, options, (fields) => {
          insert.run(...fields);
        });

        convertedFiles += 1;
        convertedLines += result.lines;

        console.log(
          `${basename(filePath)} -> ${basename(outputPath)} | tipo=${layout.type} | linhas=${result.lines}`,
        );
      }

      db.run("COMMIT");
    } catch (error) {
      if (db.inTransaction) {
        db.run("ROLLBACK");
      }
      throw error;
    }

    return {
      files: convertedFiles,
      lines: convertedLines,
      output: outputPath,
    };
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  const options = parseArgs(Bun.argv.slice(2), "convert-csv-to-sqlite.ts");
  const files = await listFiles(options.inputDir);

  if (files.length === 0) {
    console.log(`Nenhum arquivo encontrado em ${options.inputDir}`);
    return;
  }

  const skipped: string[] = [];
  const groupedByType = new Map<string, { layout: Layout; files: string[] }>();

  for (const filePath of files) {
    const layout = detectLayout(filePath);
    if (!layout) {
      skipped.push(filePath);
      continue;
    }

    const existing = groupedByType.get(layout.type);
    if (existing) {
      existing.files.push(filePath);
    } else {
      groupedByType.set(layout.type, { layout, files: [filePath] });
    }
  }

  let convertedFiles = 0;
  let convertedLines = 0;
  let generatedDatabases = 0;

  const groups = Array.from(groupedByType.values()).sort((a, b) => a.layout.type.localeCompare(b.layout.type));
  for (const group of groups) {
    const result = await convertCategory(group.files, group.layout, options);
    convertedFiles += result.files;
    convertedLines += result.lines;
    generatedDatabases += 1;

    console.log(
      `${basename(result.output)} | tipo=${group.layout.type} | arquivos=${result.files} | linhas=${result.lines}`,
    );
  }

  console.log("");
  console.log(`Arquivos convertidos: ${convertedFiles}`);
  console.log(`Bancos sqlite gerados: ${generatedDatabases}`);
  console.log(`Total de linhas convertidas: ${convertedLines}`);

  if (skipped.length > 0) {
    console.log(`Arquivos ignorados (layout nao reconhecido): ${skipped.length}`);
    for (const filePath of skipped) {
      console.log(`- ${filePath}`);
    }
  }
}

main().catch((error) => {
  console.error("Falha na conversao:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
