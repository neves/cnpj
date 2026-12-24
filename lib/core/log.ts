import { configureSync, getLogger } from "@logtape/logtape";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname, resolve } from "node:path";

type Fields = Record<string, string | number | boolean | undefined>;
type Usage = ReturnType<typeof Bun.spawnSync>["resourceUsage"];
let active = false;
let consoleEnabled = false;
const pending = new Set<Finish>();
const log = getLogger("cnpj");

// Only at phase boundaries. Each JSON line is a single append, including
// when the parent and its workers are writing to the same file.
export function startTask(task: string, month?: string) {
  if (Bun.env.CNPJ_LOG === "0") return;
  if (Bun.env.CNPJ_LOG === "console") {
    consoleEnabled = true;
    trackTask(task);
    return;
  }
  if (
    ["mes:status", "ajuda", "raizes:consultar"].includes(task) &&
    !Bun.env.CNPJ_LOG_FILE &&
    Bun.env.CNPJ_LOG !== "1"
  )
    return;
  const run = Bun.env.CNPJ_RUN_ID ?? Bun.randomUUIDv7();
  const file = resolve(
    Bun.env.CNPJ_LOG_FILE ??
      `${import.meta.dir}/../../tmp/logs/${run.replace(/[^a-zA-Z0-9_-]/g, "_")}.jsonl`,
  );
  let fd: number;
  try {
    mkdirSync(dirname(file), { recursive: true });
    fd = openSync(file, "a", 0o600);
  } catch {
    console.error("LogTape: não foi possível abrir o log de desempenho.");
    return;
  }
  Bun.env.CNPJ_RUN_ID = run;
  Bun.env.CNPJ_LOG_FILE = file;
  if (month && /^\d{4}-\d{2}$/.test(month)) Bun.env.CNPJ_MONTH = month;
  configureSync({
    sinks: {
      json(record) {
        if (!active) return;
        try {
          writeSync(
            fd,
            JSON.stringify({
              time: new Date(record.timestamp).toISOString(),
              level: record.level,
              run,
              task,
              month: Bun.env.CNPJ_MONTH,
              pid: process.pid,
              ...record.properties,
            }) + "\n",
          );
        } catch {
          active = false;
          console.error("LogTape: falha ao gravar o log de desempenho.");
        }
      },
    },
    loggers: [
      { category: ["cnpj"], sinks: ["json"] },
      { category: ["logtape", "meta"], sinks: [] },
    ],
  });
  active = true;
  trackTask(task, () => closeSync(fd));
}

function trackTask(task: string, close?: () => void) {
  const end = phase("task", {}, task);
  process.once("exit", (code) => {
    pending.delete(end);
    for (const finish of pending) finish({ exitCode: code }, true);
    // An absent root is a normal negative lookup, with CLI exit status 1.
    const absent = task === "raizes:consultar" && code === 1;
    end({ exitCode: code }, code !== 0 && !absent);
    close?.();
  });
}

export function event(stage: string, fields: Fields = {}) {
  if (active) log.info("metric", { stage, ...fields });
}

export function childUsage(usage?: Usage): Fields {
  return usage
    ? {
        childCpuMs: Number(usage.cpuTime.total) / 1000,
        childPeakRssKiB: Math.round(usage.maxRSS / 1024),
        childReadBytes: usage.ops.in * 512,
        childWriteBytes: usage.ops.out * 512,
      }
    : {};
}

type Finish = (details?: Fields, failed?: boolean) => void;
const noop: Finish = () => {};
export function phase(stage: string, fields: Fields = {}, label?: string): Finish {
  if (!active && !consoleEnabled) return noop;
  const start = performance.now();
  const base = active ? process.resourceUsage() : undefined;
  event(stage, { ...fields, event: "start" });
  const finish: Finish = (details = {}, failed = false) => {
    pending.delete(finish);
    const elapsedMs = Math.round((performance.now() - start) * 1000) / 1000;
    if (consoleEnabled) {
      const subject = fields.archive ?? fields.file ?? fields.table;
      const name = label ?? (subject ? `${stage} ${subject}` : stage);
      const duration = (elapsedMs / 1000).toFixed(3);
      console.error(failed ? `ERRO ${name} (${duration}s)` : `OK ${name} (${duration}s)`);
    }
    if (!base) return;
    const usage = process.resourceUsage();
    const rows = details.rows ?? fields.rows;
    const bytes = details.bytes ?? fields.bytes;
    const rate = (value: unknown) =>
      typeof value === "number" && elapsedMs > 0
        ? Math.round((value * 1000) / elapsedMs)
        : undefined;
    const metrics = {
      stage,
      ...fields,
      ...details,
      event: failed ? "error" : "end",
      elapsedMs,
      cpuMs:
        (usage.userCPUTime +
          usage.systemCPUTime -
          base.userCPUTime -
          base.systemCPUTime) /
        1000,
      peakRssKiB: usage.maxRSS,
      readBytes: (usage.fsRead - base.fsRead) * 512,
      writeBytes: (usage.fsWrite - base.fsWrite) * 512,
      majorFaults: usage.majorPageFault - base.majorPageFault,
      rowsPerSec: rate(rows),
      bytesPerSec: rate(bytes),
    };
    if (failed) log.error("metric", metrics);
    else log.info("metric", metrics);
  };
  pending.add(finish);
  return finish;
}
export function timed<T>(stage: string, fields: Fields, fn: () => T): T {
  const end = phase(stage, fields);
  try {
    const result = fn();
    end();
    return result;
  } catch (err) {
    end({}, true);
    throw err;
  }
}
