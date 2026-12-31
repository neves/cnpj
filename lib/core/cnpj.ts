export const cnpjTables = ["empresas", "estabelecimentos", "simples", "socios"] as const;

// Legacy snapshots may store padded numeric keys as text. Keep the existing
// null/empty-key handling and exclude keys containing non-decimal characters.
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
