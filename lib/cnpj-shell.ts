import { basename } from "node:path";
import { childUsage, phase, startTask } from "./cnpj-log.ts";

// One logger for the entire shell task, never one Bun process per record.
const [task, script, ...args] = Bun.argv.slice(2);
startTask(task, basename(args[0] ?? ""));
const end = phase("shell");
const child = Bun.spawn(["bash", script, ...args], {
  env: { ...Bun.env, CNPJ_SHELL_TASK: task },
  stdio: ["inherit", "inherit", "inherit", "pipe"],
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => child.kill(signal));
// FD 3 carries only stage names, safe identifiers and sizes. Bash uses
// builtins so even compression of many files needs no extra processes.
async function metrics(fd: number) {
  let pending = "";
  let finish: ReturnType<typeof phase> | undefined;
  for await (const chunk of Bun.file(fd).stream()) {
    const lines = (pending + Buffer.from(chunk).toString()).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const [stage, id, size] = line.split(" ");
      if (stage === "end" || stage === "error") {
        finish?.({ outputBytes: id ? Number(id) : undefined }, stage === "error");
        finish = undefined;
      } else {
        finish = phase(stage, {
          file: id || undefined,
          bytes: size ? Number(size) : undefined,
        });
      }
    }
  }
}
const stream = metrics(child.stdio[3] as number);
const exitCode = await child.exited;
await stream;
end({ exitCode, ...childUsage(child.resourceUsage()) }, exitCode !== 0);
process.exitCode = exitCode;
