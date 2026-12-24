import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  appendDiff,
  createHistory,
  diffSnapshots,
  historyTables,
} from "../lib/history/historico.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(tmpdir() + "/cnpj-historico-");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function snapshot(name: string, rows: string) {
  const path = dir + "/" + name + ".sqlite";
  using db = new Database(path);
  db.exec(
    "CREATE TABLE paises(codigo, descricao); INSERT INTO paises VALUES " + rows,
  );
  return path;
}

test("consolida eventos, preserva meses vazios e separa mudanças da mesma chave", () => {
  using db = new Database(":memory:");
  createHistory(db);
  const a = snapshot("a", "(1,'A'),(2,'B')");
  const b = snapshot("b", "(1,'C'),(3,'D')");
  function add(month: string, before: string, after: string) {
    const path = dir + "/" + month + ".sqlite";
    diffSnapshots(path, month, before, after, "paises");
    appendDiff(db, month, path, "teste", "paises");
  }
  add("2024-12", a, b);
  add("2025-01", b, b);
  add("2025-02", b, a);
  expect(db.query("SELECT count(*) FROM competencias").values()).toEqual([[3]]);
  expect(db.query("SELECT count(*) FROM paises_historico").values()).toEqual([
    [8],
  ]);
  expect(
    db
      .query(
        "SELECT mes,codigo,operacao,descricao_anterior,descricao_atual FROM paises_modificacoes ORDER BY mes,codigo",
      )
      .values(),
  ).toEqual([
    ["2024-12", 1, "alteracao", "A", "C"],
    ["2024-12", 2, "exclusao", "B", null],
    ["2024-12", 3, "inclusao", null, "D"],
    ["2025-02", 1, "alteracao", "C", "A"],
    ["2025-02", 2, "inclusao", null, "B"],
    ["2025-02", 3, "exclusao", "D", null],
  ]);
});

test("rejeita competência incorreta e alteração incompleta sem gravar o mês", () => {
  using db = new Database(":memory:");
  createHistory(db);
  const path = dir + "/diff.sqlite";
  using diff = new Database(path);
  diff.exec(`CREATE TABLE competencias(anterior,atual);
    INSERT INTO competencias VALUES ('2024-11','2024-12');
    CREATE TABLE paises(codigo,descricao,mudanca_id,evento);
    INSERT INTO paises VALUES (1,'A',1,2)`);
  expect(() => appendDiff(db, "2025-01", path, "teste", "paises")).toThrow(
    "Competências",
  );
  expect(() => appendDiff(db, "2024-12", path, "teste", "paises")).toThrow(
    "Eventos",
  );
  expect(db.query("SELECT * FROM competencias").all()).toEqual([]);
  expect(db.query("SELECT * FROM paises_historico").all()).toEqual([]);
});

test("separa eventos com o mesmo mês e código zero em motivos, naturezas e qualificações", () => {
  using db = new Database(":memory:");
  createHistory(db);
  const path = dir + "/diff.sqlite";
  using diff = new Database(path);
  diff.exec(`CREATE TABLE competencias(anterior,atual);
    INSERT INTO competencias VALUES ('2025-08','2025-09');
    CREATE TABLE paises(codigo,descricao,mudanca_id,evento);
    CREATE TABLE qualificacoes(codigo,descricao,mudanca_id,evento);
    INSERT INTO qualificacoes VALUES (0,'Não informado',1,2),(0,'Não informada',1,3);
    CREATE TABLE naturezas(codigo,descricao,mudanca_id,evento);
    INSERT INTO naturezas VALUES (0,'Natureza Jurídica não informada',1,1);
    CREATE TABLE motivos(codigo,descricao,mudanca_id,evento);
    INSERT INTO motivos VALUES (0,'SEM MOTIVO',1,0);
    CREATE TABLE cnaes(codigo,descricao,mudanca_id,evento);
    INSERT INTO cnaes VALUES (111301,'Cultivo de arroz',1,1);
    CREATE TABLE municipios(codigo,descricao,mudanca_id,evento);
    INSERT INTO municipios VALUES (6715,'MOGI-GUACU',1,2),(6715,'MOGI GUACU',1,3)`);
  for (const table of historyTables)
    appendDiff(db, "2025-09", path, "geral", table);
  expect(db.query("SELECT * FROM motivos_modificacoes").values()).toEqual([
    ["2025-09", 0, 1, "exclusao", "SEM MOTIVO", null],
  ]);
  expect(
    db.query("SELECT tabela FROM competencias ORDER BY tabela").values(),
  ).toEqual([
    ["cnaes"],
    ["motivos"],
    ["municipios"],
    ["naturezas"],
    ["paises"],
    ["qualificacoes"],
  ]);
  expect(db.query("SELECT * FROM qualificacoes_modificacoes").values()).toEqual(
    [["2025-09", 0, 1, "alteracao", "Não informado", "Não informada"]],
  );
  expect(db.query("SELECT * FROM naturezas_modificacoes").values()).toEqual([
    ["2025-09", 0, 1, "inclusao", null, "Natureza Jurídica não informada"],
  ]);
  expect(db.query("SELECT * FROM cnaes_modificacoes").values()).toEqual([
    ["2025-09", 111301, 1, "inclusao", null, "Cultivo de arroz"],
  ]);
  expect(db.query("SELECT * FROM paises_modificacoes").all()).toEqual([]);
  expect(db.query("SELECT * FROM municipios_modificacoes").values()).toEqual([
    ["2025-09", 6715, 1, "alteracao", "MOGI-GUACU", "MOGI GUACU"],
  ]);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
