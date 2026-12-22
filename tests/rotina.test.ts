import { expect, test } from "bun:test";
import { pending } from "../.github/rotina.ts";

const files = [
  "Cnaes",
  "Motivos",
  "Municipios",
  "Naturezas",
  "Paises",
  "Qualificacoes",
  "Simples",
  ...["Empresas", "Estabelecimentos", "Socios"].flatMap((name) =>
    Array.from({ length: 10 }, (_, i) => name + i)
  ),
].map((s) => s + ".zip");
const ready = async (url: string) =>
  url.endsWith("arquivos/") ? ["2027-01-12/", "2027-02-14/"] : files;
const tags = new Set(["cnpj-2026-12", "cnpj-historico-2026-11"]);

test("aguarda dia 15 e escolhe a primeira competência pendente", async () => {
  expect(await pending(tags, "2026-12-22", ready)).toBeUndefined();
  expect(await pending(tags, "2027-01-14", ready)).toBeUndefined();
  expect(await pending(tags, "2027-01-15", ready)).toEqual({
    month: "2027-01",
    publish: true,
  });
  expect(await pending(tags, "2027-02-15", ready)).toEqual({
    month: "2027-01",
    publish: true,
  });
});

test("ignora diretório ausente ou publicação incompleta", async () => {
  expect(await pending(tags, "2027-01-15", async () => ["2027-02-14/"]))
    .toBeUndefined();
  expect(
    await pending(
      tags,
      "2027-01-15",
      async (url) =>
        url.endsWith("arquivos/") ? ["2027-01-13/"] : files.slice(1),
    ),
  ).toBeUndefined();
});

test("retoma após publicação e não repete histórico pronto", async () => {
  const published = new Set([...tags, "cnpj-2027-01"]);
  expect(await pending(published, "2027-01-16", ready)).toEqual({
    month: "2027-01",
    publish: false,
  });
  published.add("cnpj-historico-2027-01");
  expect(await pending(published, "2027-01-17", ready)).toBeUndefined();
  expect(await pending(published, "2027-02-15", ready)).toEqual({
    month: "2027-02",
    publish: true,
  });
});

test("um release posterior não oculta uma lacuna na série", async () => {
  const gap = new Set([...tags, "cnpj-2027-02", "cnpj-historico-2027-02"]);
  expect(await pending(gap, "2027-03-15", ready)).toEqual({
    month: "2027-01",
    publish: true,
  });
});
