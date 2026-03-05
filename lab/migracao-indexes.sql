BEGIN;

-- empresa
CREATE INDEX IF NOT EXISTS idx_empresa_cnpj_basico
  ON "empresa" ("cnpj_basico");
CREATE INDEX IF NOT EXISTS idx_empresa_natureza_juridica
  ON "empresa" ("natureza_juridica");
CREATE INDEX IF NOT EXISTS idx_empresa_qualificacao_responsavel
  ON "empresa" ("qualificacao_responsavel");
CREATE INDEX IF NOT EXISTS idx_empresa_porte_empresa
  ON "empresa" ("porte_empresa");

-- estabelecimento
CREATE INDEX IF NOT EXISTS idx_estabelecimento_cnpj_basico
  ON "estabelecimento" ("cnpj_basico");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_cnpj_completo
  ON "estabelecimento" ("cnpj_basico", "cnpj_ordem", "cnpj_dv");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_cnae_fiscal_principal
  ON "estabelecimento" ("cnae_fiscal_principal");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_situacao_cadastral
  ON "estabelecimento" ("situacao_cadastral");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_motivo_situacao_cadastral
  ON "estabelecimento" ("motivo_situacao_cadastral");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_uf_municipio
  ON "estabelecimento" ("uf", "municipio");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_pais
  ON "estabelecimento" ("pais");
CREATE INDEX IF NOT EXISTS idx_estabelecimento_cep
  ON "estabelecimento" ("cep");

-- socio
CREATE INDEX IF NOT EXISTS idx_socio_cnpj_basico
  ON "socio" ("cnpj_basico");
CREATE INDEX IF NOT EXISTS idx_socio_cpf_cnpj_socio
  ON "socio" ("cpf_cnpj_socio");
CREATE INDEX IF NOT EXISTS idx_socio_qualificacao_socio
  ON "socio" ("qualificacao_socio");
CREATE INDEX IF NOT EXISTS idx_socio_representante_legal
  ON "socio" ("representante_legal");
CREATE INDEX IF NOT EXISTS idx_socio_pais
  ON "socio" ("pais");

-- simples
CREATE INDEX IF NOT EXISTS idx_simples_cnpj_basico
  ON "simples" ("cnpj_basico");
CREATE INDEX IF NOT EXISTS idx_simples_opcao_pelo_simples
  ON "simples" ("opcao_pelo_simples");
CREATE INDEX IF NOT EXISTS idx_simples_opcao_pelo_mei
  ON "simples" ("opcao_pelo_mei");

-- pais
CREATE INDEX IF NOT EXISTS idx_pais_codigo_pais
  ON "pais" ("codigo_pais");

-- municipio
CREATE INDEX IF NOT EXISTS idx_municipio_codigo_municipio
  ON "municipio" ("codigo_municipio");

-- qualificacao
CREATE INDEX IF NOT EXISTS idx_qualificacao_codigo_qualificacao_socio
  ON "qualificacao" ("codigo_qualificacao_socio");

-- natureza_juridica
CREATE INDEX IF NOT EXISTS idx_natureza_juridica_codigo_natureza_juridica
  ON "natureza_juridica" ("codigo_natureza_juridica");

-- cnae
CREATE INDEX IF NOT EXISTS idx_cnae_codigo_cnae
  ON "cnae" ("codigo_cnae");

-- motivo
CREATE INDEX IF NOT EXISTS idx_motivo_codigo_motivo_situacao_cadastral
  ON "motivo" ("codigo_motivo_situacao_cadastral");

COMMIT;
