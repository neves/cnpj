import { expect, test } from "bun:test";
import { pathFor, stats, warm } from "../lib/autocomplete/warm";

test("20.000 caminhos únicos no layout C5", () => {
  const paths = Array.from({ length: 20000 }, (_, i) => pathFor(i));
  expect(new Set(paths).size).toBe(20000);
  expect(paths[0]).toBe("/000/00.bin");
  expect(paths[100]).toBe("/001/00.bin");
  expect(paths.at(-1)).toBe("/199/99.bin");
});

test("percentis por posto mais próximo", () => {
  expect(stats(Array.from({ length: 100 }, (_, i) => 100 - i)))
    .toEqual({ mean: 50.5, p50: 50, p95: 95, p99: 99 });
});

test("rejeita concorrência inválida antes das requisições", async () => {
  for (const value of [0, 1.5, 65, NaN])
    await expect(warm(value)).rejects.toThrow("Concorrência");
});
