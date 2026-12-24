import { appendFileSync } from "node:fs";

const total = 20000;

export function stats(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p / 100) - 1];
  return {
    mean: sorted.reduce((sum, n) => sum + n, 0) / sorted.length,
    p50: percentile(50), p95: percentile(95), p99: percentile(99),
  };
}

export function pathFor(i: number) {
  return "/" + String(Math.floor(i / 100)).padStart(3, "0") +
    "/" + String(i % 100).padStart(2, "0") + ".bin";
}

export async function warm(parallel: number, country?: string, count = total, target = "ativos") {
  if (!["ativos","inativos"].includes(target)) throw Error("Base inválida");
  const base = "https://" + target + ".cnpjs.workers.dev";
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 64)
    throw Error("Concorrência deve ser um inteiro entre 1 e 64");
  const trace = await fetch(base + "/cdn-cgi/trace", { signal: AbortSignal.timeout(15000) });
  const text = await trace.text();
  const loc = text.match(/^loc=(\w+)/m)?.[1];
  const colo = text.match(/^colo=(\w+)/m)?.[1];
  const origin = `base=${target} loc=${loc} colo=${colo} concurrency=${parallel}`;
  console.log(origin);
  if (!trace.ok || !loc || (country && country !== loc))
    throw Error("País de saída não confirmado: " + country);

  const start = performance.now();
  const elapsed = () => ((performance.now() - start) / 1000).toFixed(3);
  const times: number[] = [];
  const cache = new Map<string, number>(), locations = new Map<string, number>();
  let next = 0, failures = 0;
  async function worker() {
    while (next < count) {
      const path = pathFor(next++);
      for (let attempt = 1; attempt <= 4; attempt++) {
        const before = performance.now();
        let status = 0, hit = "UNKNOWN", pop = "UNKNOWN", error = "";
        try {
          const response = await fetch(base + path, {
            method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(15000),
          });
          status = response.status;
          hit = response.headers.get("cf-cache-status") ?? hit;
          pop = response.headers.get("cf-ray")?.split("-")[1] ?? pop;
        } catch (e) {
          error = String(e);
        }
        const ms = performance.now() - before;
        times.push(ms);
        cache.set(hit, (cache.get(hit) ?? 0) + 1);
        locations.set(pop, (locations.get(pop) ?? 0) + 1);
        console.log(`elapsed=${elapsed()}s ${path} attempt=${attempt} ms=${ms.toFixed(2)} status=${status} cache=${hit} colo=${pop} ${error}`);
        if (status === 200) break;
        if (attempt === 4 || (status && status < 500 && ![408, 429].includes(status))) {
          failures++;
          break;
        }
        await Bun.sleep(1000 * 2 ** (attempt - 1));
      }
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  const latency = Object.entries(stats(times)).map(([k,v]) => k + "=" + v.toFixed(2) + "ms").join(" ");
  const summary = [origin, `elapsed=${elapsed()}s files=${count} attempts=${times.length} failures=${failures}`,
    latency, "cache=" + JSON.stringify(Object.fromEntries(cache)),
    "colo=" + JSON.stringify(Object.fromEntries(locations))].join("\n");
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, "~~~\n" + summary + "\n~~~\n");
  if (failures) throw Error(failures + " arquivos com falha");
}

if (import.meta.main) await warm(Number(Bun.argv[2] ?? 1), Bun.argv[3], total, Bun.argv[4]);
