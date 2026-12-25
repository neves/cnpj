const domain = "codigo descricao";

export const layouts = {
  empresas:
    "cnpj_basico razao_social natureza_juridica qualificacao_responsavel capital_social porte_empresa ente_federativo_responsavel",
  estabelecimentos:
    "cnpj_basico cnpj_ordem cnpj_dv identificador_matriz_filial nome_fantasia situacao_cadastral data_situacao_cadastral motivo_situacao_cadastral nome_cidade_exterior pais data_inicio_atividade cnae_fiscal_principal cnae_fiscal_secundaria tipo_logradouro logradouro numero complemento bairro cep uf municipio ddd_1 telefone_1 ddd_2 telefone_2 ddd_fax fax correio_eletronico situacao_especial data_situacao_especial",
  simples:
    "cnpj_basico opcao_simples data_opcao_simples data_exclusao_simples opcao_mei data_opcao_mei data_exclusao_mei",
  socios:
    "cnpj_basico identificador_socio nome_socio cnpj_cpf_socio qualificacao_socio data_entrada_sociedade pais representante_legal nome_representante qualificacao_representante_legal faixa_etaria",
  cnaes: domain,
  municipios: domain,
  motivos: domain,
  paises: domain,
  naturezas: domain,
  qualificacoes: domain,
};

// Fixed-width codes and dates have a known representation, including padding.
export const integerColumns: Partial<Record<keyof typeof layouts, string[]>> = {
  empresas: [
    "cnpj_basico",
    "natureza_juridica",
    "qualificacao_responsavel",
    "capital_social",
  ],
  estabelecimentos: [
    "cnpj_basico",
    "cnpj_ordem",
    "cnpj_dv",
    "data_situacao_cadastral",
    "data_inicio_atividade",
    "data_situacao_especial",
    "motivo_situacao_cadastral",
    "pais",
    "cnae_fiscal_principal",
    "municipio",
  ],
  simples: [
    "cnpj_basico",
    "data_opcao_simples",
    "data_exclusao_simples",
    "data_opcao_mei",
    "data_exclusao_mei",
  ],
  socios: [
    "cnpj_basico",
    "cnpj_cpf_socio",
    "qualificacao_socio",
    "data_entrada_sociedade",
    "pais",
    "representante_legal",
    "qualificacao_representante_legal",
  ],
  cnaes: ["codigo"],
  municipios: ["codigo"],
  motivos: ["codigo"],
  paises: ["codigo"],
  naturezas: ["codigo"],
  qualificacoes: ["codigo"],
};

type Table = keyof typeof layouts;

const compact: Partial<Record<Table, string[]>> = {
  empresas: ["porte_empresa"],
  estabelecimentos: [
    "identificador_matriz_filial",
    "situacao_cadastral",
    "numero",
    "cep",
    "ddd_1",
    "telefone_1",
    "ddd_2",
    "telefone_2",
    "ddd_fax",
    "fax",
  ],
  socios: ["identificador_socio", "faixa_etaria"],
};

// The position is the stored code. Append new values without reordering.
export const logradouroTypes = [
  "RUA", "AVENIDA", "ESTRADA", "PRACA", "RODOVIA", "TRAVESSA", "QUADRA",
  "10A RUA", "PRAÇA", "ALAMEDA", "FAZENDA", "SITIO", "VILA", "SETOR",
  "10A AVENIDA", "AREA", "CONJUNTO", "LOTEAMENTO", "RESIDENCIAL",
] as const;

const logradouroCases = logradouroTypes
  .map((type, code) => `WHEN '${type.replaceAll("'", "''")}' THEN ${code}`)
  .join(" ");

// Canonicalize these fields when comparing old text snapshots with new imports.
export function comparisonValue(table: Table, column: string, value: string) {
  if (table === "estabelecimentos") {
    if (column === "tipo_logradouro")
      return `CASE ${value} COLLATE BINARY ${logradouroCases} ELSE ${value} END`;
    if (column === "cnae_fiscal_secundaria") {
      const digits = "[0-9]".repeat(7);
      return `CASE WHEN typeof(${value})='text' AND ${value} GLOB '${digits}' AND instr(${value},char(0))=0 THEN CAST(${value} AS INTEGER) ELSE ${value} END`;
    }
  }
  return value;
}

// Generate identical expressions for bound CSV fields, staged CSV and legacy snapshots.
export function storageExpression(table: Table, column: string, value: string) {
  if (table === "estabelecimentos" && (column === "cnae_fiscal_secundaria" || column === "tipo_logradouro"))
    return comparisonValue(table, column, value);
  if (
    table === "simples" &&
    (column === "opcao_simples" || column === "opcao_mei")
  )
    return `CASE ${value} WHEN 'S' THEN 1 WHEN 'N' THEN 0 ELSE ${value} END`;
  if (compact[table]?.includes(column)) {
    // Only compact text that survives a decimal round trip, including padding.
    return `CASE WHEN CAST(CAST(${value} AS INTEGER) AS TEXT) IS ${value} THEN CAST(${value} AS INTEGER) ELSE ${value} END`;
  }
  if (!integerColumns[table]?.includes(column)) return value;
  if (table === "empresas" && column === "capital_social") {
    const whole = `substr(${value},1,instr(${value},',')-1)`;
    const magnitude =
      `CASE WHEN substr(${whole},1,1)='-' THEN substr(${whole},2) ` +
      `ELSE ${whole} END`;
    const fraction = `substr(${value},instr(${value},',')+1)`;
    const validDecimal =
      `instr(${value},',')>0 AND instr(${fraction},',')=0 AND ` +
      `${magnitude}<>'' AND ${magnitude} NOT GLOB '*[^0-9]*' AND ` +
      `length(${fraction})=2 AND ${fraction} NOT GLOB '*[^0-9]*'`;
    const rounded =
      `CASE WHEN substr(${whole},1,1)='-' ` +
      `THEN CAST(${whole} AS INTEGER)-CASE WHEN CAST(${fraction} AS INTEGER)>=50 THEN 1 ELSE 0 END ` +
      `ELSE CAST(${whole} AS INTEGER)+CASE WHEN CAST(${fraction} AS INTEGER)>=50 THEN 1 ELSE 0 END END`;
    return (
      `CASE WHEN ${value} IS NULL OR ${value}='' THEN ${value} ` +
      `WHEN ${validDecimal} THEN ` +
      `${rounded} ` +
      `ELSE ${value} END`
    );
  }
  if (
    table === "socios" &&
    ["cnpj_cpf_socio", "representante_legal"].includes(column)
  ) {
    const isMask =
      `length(${value})=11 AND substr(${value},1,3)='***' AND ` +
      `substr(${value},10,2)='**' AND substr(${value},4,6) NOT GLOB '*[^0-9]*'`;
    const isCpf = `length(${value})=11 AND ${value} NOT GLOB '*[^0-9]*'`;
    const isCnpj =
      column === "cnpj_cpf_socio" &&
      `length(${value})=14 AND ${value} NOT GLOB '*[^0-9]*'`;
    return (
      `CASE WHEN typeof(${value}) <> 'text' THEN ${value} WHEN ${isMask} THEN CAST(substr(${value},4,6) AS INTEGER) ` +
      `WHEN ${isCpf} THEN CAST(${value} AS INTEGER)+1000000000000 ` +
      (isCnpj
        ? `WHEN ${isCnpj} THEN CAST(${value} AS INTEGER)+100000000000000 `
        : "") +
      `ELSE ${value} END`
    );
  }
  return `CASE WHEN typeof(${value})='text' AND length(${value}) BETWEEN 1 AND 18 AND ${value} NOT GLOB '*[^0-9]*' THEN CAST(${value} AS INTEGER) ELSE ${value} END`;
}

export function storageValues(table: Table, bound = false) {
  return layouts[table]
    .split(" ")
    .map((field, i) =>
      storageExpression(table, field, bound ? `?${i + 1}` : field),
    )
    .join(", ");
}

if (import.meta.main) {
  for (const table of Object.keys(layouts) as Table[]) {
    await Bun.write(
      `${Bun.argv[2]}/${table}.sql`,
      `CREATE TEMP TABLE raw (${layouts[table].split(" ").join(", ")});
.import --schema temp --csv --colsep ";" /dev/stdin raw
INSERT INTO ${table}.${table} SELECT ${storageValues(table)} FROM temp.raw ORDER BY rowid;
`,
    );
  }
}

// Keep complex conversions in the shared SQL. Native workers bind the
// common integer cases directly and use text for every other input.
export function nativeInsert(table: Table) {
  let kinds = "";
  const values = layouts[table].split(" ").map((field, i) => {
    const param = "?" + (i + 1);
    if (compact[table]?.includes(field)) {
      kinds += "c";
      return param;
    }
    if (
      integerColumns[table]?.includes(field) &&
      !["capital_social", "cnpj_cpf_socio", "representante_legal"].includes(
        field,
      )
    ) {
      kinds += "d";
      return param;
    }
    kinds += "t";
    return storageExpression(table, field, param);
  });
  return {
    kinds,
    sql: `INSERT INTO main.${table} VALUES (${values.join(",")})`,
  };
}

// Legacy snapshots may store padded numeric keys as text. Keep the existing
// null/empty-key handling and exclude keys containing non-decimal characters.
export const cnpjTables = ["empresas", "estabelecimentos", "simples", "socios"] as const;

export function numericCnpjPredicate(table: string, alias?: string) {
  if (!cnpjTables.some((name) => name === table)) return "1";
  const fields = table === "estabelecimentos" ? ["cnpj_basico", "cnpj_ordem"] : ["cnpj_basico"];
  return fields.map((field) => {
    const name = alias ? `${alias}.${field}` : field;
    return `COALESCE(${name}, '') NOT GLOB '*[^0-9]*'`;
  }).join(" AND ");
}

export function hasNonNumericCnpjKey(table: string, row: readonly string[]) {
  return cnpjTables.some((name) => name === table) &&
    (/[^0-9]/.test(row[0]) || (table === "estabelecimentos" && /[^0-9]/.test(row[1])));
}
