import { basename, join } from "node:path";

export type Layout = {
  type: string;
  pattern: RegExp;
  columns: readonly string[];
};

export type CliEncoding = "latin1" | "utf8";

export type CliOptions = {
  inputDir: string;
  encoding: CliEncoding;
  maxLines?: number;
};

const DEFAULT_INPUT_DIR = "zips/csv";

export const LAYOUTS: readonly Layout[] = [
  {
    type: "empresa",
    pattern: /\.EMPRECSV$/i,
    columns: [
      "cnpj_basico",
      "razao_social_nome_empresarial",
      "natureza_juridica",
      "qualificacao_responsavel",
      "capital_social",
      "porte_empresa",
      "ente_federativo_responsavel",
    ],
  },
  {
    type: "estabelecimento",
    pattern: /\.ESTABELE$/i,
    columns: [
      "cnpj_basico",
      "cnpj_ordem",
      "cnpj_dv",
      "identificador_matriz_filial",
      "nome_fantasia",
      "situacao_cadastral",
      "data_situacao_cadastral",
      "motivo_situacao_cadastral",
      "nome_cidade_exterior",
      "pais",
      "data_inicio_atividade",
      "cnae_fiscal_principal",
      "cnae_fiscal_secundaria",
      "tipo_logradouro",
      "logradouro",
      "numero",
      "complemento",
      "bairro",
      "cep",
      "uf",
      "municipio",
      "ddd_1",
      "telefone_1",
      "ddd_2",
      "telefone_2",
      "ddd_fax",
      "fax",
      "correio_eletronico",
      "situacao_especial",
      "data_situacao_especial",
    ],
  },
  {
    type: "socio",
    pattern: /\.SOCIOCSV$/i,
    columns: [
      "cnpj_basico",
      "identificador_socio",
      "nome_socio_razao_social",
      "cpf_cnpj_socio",
      "qualificacao_socio",
      "data_entrada_sociedade",
      "pais",
      "representante_legal",
      "nome_representante",
      "qualificacao_representante_legal",
      "faixa_etaria",
    ],
  },
  {
    type: "simples",
    pattern: /\.SIMPLES\.CSV\./i,
    columns: [
      "cnpj_basico",
      "opcao_pelo_simples",
      "data_opcao_pelo_simples",
      "data_exclusao_do_simples",
      "opcao_pelo_mei",
      "data_opcao_pelo_mei",
      "data_exclusao_do_mei",
    ],
  },
  {
    type: "pais",
    pattern: /\.PAISCSV$/i,
    columns: ["codigo_pais", "descricao_pais"],
  },
  {
    type: "municipio",
    pattern: /\.MUNICCSV$/i,
    columns: ["codigo_municipio", "descricao_municipio"],
  },
  {
    type: "qualificacao",
    pattern: /\.QUALSCSV$/i,
    columns: ["codigo_qualificacao_socio", "descricao_qualificacao_socio"],
  },
  {
    type: "natureza_juridica",
    pattern: /\.NATJUCSV$/i,
    columns: ["codigo_natureza_juridica", "descricao_natureza_juridica"],
  },
  {
    type: "cnae",
    pattern: /\.CNAECSV$/i,
    columns: ["codigo_cnae", "descricao_cnae"],
  },
  {
    type: "motivo",
    pattern: /\.MOTICSV$/i,
    columns: ["codigo_motivo_situacao_cadastral", "descricao_motivo_situacao_cadastral"],
  },
];

function printUsage(scriptName: string): void {
  console.log(
    [
      "Uso:",
      `  bun run ${scriptName} [--input-dir <dir>] [--encoding latin1|utf8] [--max-lines <n>]`,
      "",
      "Exemplo:",
      `  bun run ${scriptName} --input-dir ${DEFAULT_INPUT_DIR}`,
    ].join("\n"),
  );
}

export function parseArgs(argv: string[], scriptName: string): CliOptions {
  const options: CliOptions = {
    inputDir: DEFAULT_INPUT_DIR,
    encoding: "latin1",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--help" || arg === "-h") {
      printUsage(scriptName);
      process.exit(0);
    }

    if (arg === "--input-dir") {
      const value = argv[i + 1];
      if (!value) {
        throw new Error("Valor ausente para --input-dir");
      }
      options.inputDir = value;
      i += 1;
      continue;
    }

    if (arg === "--encoding") {
      const value = argv[i + 1];
      if (value !== "latin1" && value !== "utf8") {
        throw new Error("Use --encoding latin1 ou --encoding utf8");
      }
      options.encoding = value;
      i += 1;
      continue;
    }

    if (arg === "--max-lines") {
      const value = argv[i + 1];
      const parsed = Number(value);
      if (!value || !Number.isInteger(parsed) || parsed <= 0) {
        throw new Error("Use --max-lines com inteiro positivo");
      }
      options.maxLines = parsed;
      i += 1;
      continue;
    }

    throw new Error(`Argumento desconhecido: ${arg}`);
  }

  return options;
}

export function detectLayout(filePath: string): Layout | undefined {
  const fileName = basename(filePath);
  return LAYOUTS.find((layout) => layout.pattern.test(fileName));
}

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let value = "";
  let inQuotes = false;
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          value += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      value += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (ch === ";") {
      fields.push(value);
      value = "";
      i += 1;
      continue;
    }

    value += ch;
    i += 1;
  }

  if (inQuotes) {
    throw new Error("Aspas nao fechadas na linha CSV");
  }

  fields.push(value);
  return fields;
}

function getDecoderLabel(encoding: CliEncoding): string {
  return encoding === "latin1" ? "iso-8859-1" : "utf-8";
}

function createLineSplitterStream(): TransformStream<string, string> {
  let carry = "";

  return new TransformStream<string, string>({
    transform(chunk, controller) {
      carry += chunk;

      while (true) {
        const newLineIndex = carry.indexOf("\n");
        if (newLineIndex === -1) {
          return;
        }

        const line = carry.slice(0, newLineIndex).replace(/\r$/, "");
        controller.enqueue(line);
        carry = carry.slice(newLineIndex + 1);
      }
    },
    flush(controller) {
      if (carry.length > 0) {
        controller.enqueue(carry.replace(/\r$/, ""));
      }
    },
  });
}

export async function* readLines(filePath: string, encoding: CliEncoding): AsyncGenerator<string> {
  const stream = Bun.file(filePath)
    .stream()
    .pipeThrough(new TextDecoderStream(getDecoderLabel(encoding)))
    .pipeThrough(createLineSplitterStream());

  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      yield value;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream can already be closed when conversion naturally reaches EOF.
    }
    reader.releaseLock();
  }
}

export async function listFiles(
  inputDir: string,
  ignoredExtensions: readonly string[] = [".jsonl", ".sqlite"],
): Promise<string[]> {
  const files: string[] = [];
  const glob = new Bun.Glob("*");
  const normalizedIgnoredExtensions = ignoredExtensions.map((extension) => extension.toLowerCase());

  try {
    for await (const relativePath of glob.scan({ cwd: inputDir, onlyFiles: true })) {
      const normalizedPath = relativePath.toLowerCase();
      if (normalizedIgnoredExtensions.some((extension) => normalizedPath.endsWith(extension))) {
        continue;
      }

      files.push(join(inputDir, relativePath));
    }
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      throw new Error(`Diretorio nao encontrado: ${inputDir}`);
    }
    throw error;
  }

  return files.sort((a, b) => a.localeCompare(b));
}
