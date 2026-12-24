#!/usr/bin/env bun

import { open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename } from "node:path";
import { detectLayout, type Layout, listFiles, parseArgs, parseCsvLine, readLines, type CliOptions } from "./lib";

const OUTPUT_BUFFER_FLUSH_THRESHOLD = 1024 * 1024;

function buildJsonObject(columns: readonly string[], fields: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < columns.length; i += 1) {
    result[columns[i]] = fields[i] ?? "";
  }
  return result;
}

async function writeChunk(output: FileSink, chunk: string): Promise<void> {
  if (chunk.length === 0) {
    return;
  }

  output.write(chunk);
  await output.flush();
}

async function closeOutput(output: FileSink, outputHandle: FileHandle): Promise<void> {
  let firstError: unknown;

  try {
    await output.end();
  } catch (error) {
    firstError = error;
  }

  try {
    await outputHandle.close();
  } catch (error) {
    if (firstError === undefined) {
      firstError = error;
    }
  }

  if (firstError !== undefined) {
    throw firstError;
  }
}

async function countFileLines(filePath: string): Promise<number> {
  let lines = 0;

  for await (const _line of readLines(filePath, "utf8")) {
    lines += 1;
  }

  return lines;
}

async function convertFile(
  filePath: string,
  layout: Layout,
  options: CliOptions,
): Promise<{ lines: number; output: string; resumedFrom: number }> {
  const outputPath = `${filePath}.jsonl`;
  const outputExists = await Bun.file(outputPath).exists();
  const resumedFrom = outputExists ? await countFileLines(outputPath) : 0;
  const outputHandle = await open(outputPath, outputExists ? "a" : "w");
  const output = Bun.file(outputHandle.fd).writer({ highWaterMark: OUTPUT_BUFFER_FLUSH_THRESHOLD });

  let lineNumber = 0;
  let converted = 0;
  let outputBuffer = "";

  try {
    for await (const line of readLines(filePath, options.encoding)) {
      lineNumber += 1;
      if (lineNumber <= resumedFrom) {
        continue;
      }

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

      const json = JSON.stringify(buildJsonObject(layout.columns, fields));
      outputBuffer += `${json}\n`;
      if (outputBuffer.length >= OUTPUT_BUFFER_FLUSH_THRESHOLD) {
        await writeChunk(output, outputBuffer);
        outputBuffer = "";
      }
      converted += 1;

      if (options.maxLines !== undefined && converted >= options.maxLines) {
        break;
      }
    }

    if (lineNumber < resumedFrom) {
      throw new Error(
        [
          `Arquivo ${basename(filePath)} com JSONL maior que CSV`,
          `csv_linhas=${lineNumber}`,
          `jsonl_linhas=${resumedFrom}`,
        ].join(" | "),
      );
    }

    await writeChunk(output, outputBuffer);

    return {
      lines: converted,
      output: outputPath,
      resumedFrom,
    };
  } finally {
    await closeOutput(output, outputHandle);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(Bun.argv.slice(2), "convert-csv-to-jsonl.ts");
  const files = await listFiles(options.inputDir, [".jsonl"]);

  if (files.length === 0) {
    console.log(`Nenhum arquivo encontrado em ${options.inputDir}`);
    return;
  }

  const skipped: string[] = [];
  let convertedFiles = 0;
  let convertedLines = 0;

  for (const filePath of files) {
    const layout = detectLayout(filePath);
    if (!layout) {
      skipped.push(filePath);
      continue;
    }

    console.log(filePath);
    const result = await convertFile(filePath, layout, options);
    convertedFiles += 1;
    convertedLines += result.lines;

    const resumeInfo = result.resumedFrom > 0 ? ` | retomando_da_linha=${result.resumedFrom + 1}` : "";
    console.log(
      `${basename(filePath)} -> ${basename(result.output)} | tipo=${layout.type} | linhas=${result.lines}${resumeInfo}`,
    );
  }

  console.log("");
  console.log(`Arquivos convertidos: ${convertedFiles}`);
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
