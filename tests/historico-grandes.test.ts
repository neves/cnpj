import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createDiffSchema } from "../lib/history/diff.ts";
import {
  appendLargeDiff,
  openLargeHistory,
  largeTables,
} from "../lib/history/historico-grande.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(tmpdir() + "/cnpj-grandes-");
  using db = new Database(dir + "/diff.sqlite");
  db.exec(`CREATE TABLE competencias(anterior,atual);
    INSERT INTO competencias VALUES ('2024-11','2024-12')`);
  createDiffSchema(db, [...largeTables]);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("preserva a chave completa, versões, operações e cobertura dos estabelecimentos", () => {
  const path = dir + "/diff.sqlite";
  using src = new Database(path);
  src.exec(`INSERT INTO estabelecimentos(cnpj_basico,cnpj_ordem,cnpj_dv,nome_fantasia,mudanca_id,evento) VALUES
    (1,1,10,'A',1,2),(1,1,10,'B',1,3),(1,1,20,'C',1,0),(1,2,10,'D',1,1)`);
  using db = openLargeHistory(":memory:", "estabelecimentos");
  appendLargeDiff(db, "estabelecimentos", "2024-12", path, "teste");
  expect(
    db
      .query(
        "SELECT exclusoes,inclusoes,alteracoes,cobertura LIKE 'parcial%' FROM competencias",
      )
      .values(),
  ).toEqual([[1, 1, 1, 1]]);
  expect(
    db
      .query(
        "SELECT operacao,nome_fantasia_anterior,nome_fantasia_atual FROM estabelecimentos_modificacoes ORDER BY cnpj_ordem,cnpj_dv",
      )
      .values(),
  ).toEqual([
    ["alteracao", "A", "B"],
    ["exclusao", "C", null],
    ["inclusao", null, "D"],
  ]);
});

test("mantém sócios idênticos com mudanca_id distintos e meses sem eventos", () => {
  const path = dir + "/diff.sqlite";
  using src = new Database(path);
  src.exec(
    `INSERT INTO socios(cnpj_basico,nome_socio,mudanca_id,evento) VALUES (7,'A',1,0),(7,'A',2,0)`,
  );
  using db = openLargeHistory(":memory:", "socios");
  appendLargeDiff(db, "socios", "2024-12", path, "teste");
  src.exec(
    "DELETE FROM socios; UPDATE competencias SET anterior='2024-12',atual='2025-01'",
  );
  appendLargeDiff(db, "socios", "2025-01", path, "teste");
  expect(
    db
      .query(
        "SELECT atual,exclusoes,cobertura FROM competencias ORDER BY atual",
      )
      .values(),
  ).toEqual([
    ["2024-12", 2, "completa"],
    ["2025-01", 0, "completa"],
  ]);
  expect(
    db
      .query("SELECT mudanca_id FROM socios_modificacoes ORDER BY mudanca_id")
      .values(),
  ).toEqual([[1], [2]]);
});

test("rejeita competências erradas, tabelas incompletas e eventos sem par", () => {
  const path = dir + "/diff.sqlite";
  using src = new Database(path);
  using db = openLargeHistory(":memory:", "empresas");
  const add = (month: string) =>
    appendLargeDiff(db, "empresas", month, path, "teste");
  expect(() => add("2024-11")).toThrow("Competências");
  src.exec(
    "CREATE TABLE diff_progresso(tabela); INSERT INTO diff_progresso VALUES ('simples')",
  );
  expect(() => add("2024-12")).toThrow("incompleto");
  src.exec(
    "INSERT INTO diff_progresso VALUES ('empresas'); INSERT INTO empresas(cnpj_basico,mudanca_id,evento) VALUES (7,1,2),(8,1,3)",
  );
  expect(() => add("2024-12")).toThrow("Eventos");
  expect(db.query("SELECT * FROM competencias").all()).toEqual([]);
});

test("uma alteração de Simples com valores nulos continua sendo uma alteração", () => {
  const path = dir + "/diff.sqlite";
  using src = new Database(path);
  src.exec(
    "INSERT INTO simples(cnpj_basico,opcao_mei,mudanca_id,evento) VALUES (1,NULL,1,2),(1,'S',1,3)",
  );
  using db = openLargeHistory(":memory:", "simples");
  appendLargeDiff(db, "simples", "2024-12", path, "teste");
  expect(
    db
      .query(
        "SELECT operacao,opcao_mei_anterior,opcao_mei_atual FROM simples_modificacoes",
      )
      .values(),
  ).toEqual([["alteracao", null, "S"]]);
});
