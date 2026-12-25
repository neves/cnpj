-- All snapshot files are attached before initialization. A missing ledger
-- must not cause a resumed import to append the same archives again.
CREATE TEMP TABLE snapshot_layout_check (
  ok INTEGER NOT NULL CONSTRAINT complete_snapshot_layout CHECK (ok = 1)
);
INSERT INTO snapshot_layout_check
SELECT count(*) = 0 OR (
  count(*) = (SELECT count(*) FROM pragma_database_list WHERE name <> 'temp')
  AND min(name = CASE schema WHEN 'main' THEN '_cnpj_import' ELSE schema END)
)
FROM pragma_table_list
WHERE schema <> 'temp' AND name NOT GLOB 'sqlite_*'
  AND NOT (schema='main' AND name IN ('_cnpj_publish', '_cnpj_transform', '_cnpj_removed', '_cnpj_storage', '_cnpj_estabelecimentos_removed', '_cnpj_estabelecimentos_merged', '_cnpj_numeric_excluded'));
DROP TABLE snapshot_layout_check;

CREATE TABLE IF NOT EXISTS _cnpj_import (archive TEXT,
  id INTEGER,
  member TEXT,
  size INTEGER,
  crc INTEGER,
  offset INTEGER DEFAULT 0,
  rows INTEGER DEFAULT 0,
  done INTEGER DEFAULT 0,
  PRIMARY KEY(archive,id));
-- Staging keeps source rowids until v8 publishes the deduplicated table.
CREATE TABLE IF NOT EXISTS empresas.empresas (cnpj_basico,
  razao_social,
  natureza_juridica,
  qualificacao_responsavel,
  capital_social,
  porte_empresa,
  ente_federativo_responsavel);
-- Staging preserves source rowids until the v5 rebuild checks duplicate keys.
CREATE TABLE IF NOT EXISTS estabelecimentos.estabelecimentos (cnpj_basico,
  cnpj_ordem,
  cnpj_dv,
  identificador_matriz_filial,
  nome_fantasia,
  situacao_cadastral,
  data_situacao_cadastral,
  motivo_situacao_cadastral,
  nome_cidade_exterior,
  pais,
  data_inicio_atividade,
  cnae_fiscal_principal,
  cnae_fiscal_secundaria,
  tipo_logradouro,
  logradouro,
  numero,
  complemento,
  bairro,
  cep,
  uf,
  municipio,
  ddd_1,
  telefone_1,
  ddd_2,
  telefone_2,
  ddd_fax,
  fax,
  correio_eletronico,
  situacao_especial,
  data_situacao_especial);
CREATE TABLE IF NOT EXISTS simples.simples (cnpj_basico,
  opcao_simples,
  data_opcao_simples,
  data_exclusao_simples,
  opcao_mei,
  data_opcao_mei,
  data_exclusao_mei,
  PRIMARY KEY (cnpj_basico)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS socios.socios (cnpj_basico,
  identificador_socio,
  nome_socio,
  cnpj_cpf_socio,
  qualificacao_socio,
  data_entrada_sociedade,
  pais,
  representante_legal,
  nome_representante,
  qualificacao_representante_legal,
  faixa_etaria);
CREATE TABLE IF NOT EXISTS cnaes.cnaes (codigo,
  descricao);
CREATE TABLE IF NOT EXISTS municipios.municipios (codigo,
  descricao);
CREATE TABLE IF NOT EXISTS motivos.motivos (codigo,
  descricao);
CREATE TABLE IF NOT EXISTS paises.paises (codigo,
  descricao);
CREATE TABLE IF NOT EXISTS naturezas.naturezas (codigo,
  descricao);
CREATE TABLE IF NOT EXISTS qualificacoes.qualificacoes (codigo,
  descricao);
