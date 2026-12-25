import { createHash } from "node:crypto";
import { mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { headerSize, monthPrefix, packCount, packName, packSize, partitionCount, widths } from "./layout.mjs";

function checkNumericOrders(bytes, name) {
  const raw = Bun.gunzipSync(bytes);
  const header = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const exceptional = header.getUint16(4, true) - header.getUint16(6, true);
  for (let i = 0; i < exceptional; i++) {
    let order = header.getUint32(633 + 5 * i, true) & 0x1fffff;
    while (order) {
      if (order % 36 > 9) throw new Error(`Regere o asset com ordem alfanumérica: ${name}`);
      order = Math.floor(order / 36);
    }
  }
}

const [month, output] = process.argv.slice(2);
if (!output) throw new Error("Uso: bun lab/autocomplete-r2/pack.mjs AAAA-MM pasta-nova");
monthPrefix(month);

const bases = ["ativos", "inativos"];
const objects = [];
const maxGzip = [0, 0];
const clientBuild = await Bun.build({
  entrypoints: [new URL("./client.mjs", import.meta.url).pathname],
  target: "browser", format: "esm", minify: true,
});
if (!clientBuild.success || clientBuild.outputs.length !== 1) throw new Error("Falha ao gerar módulo R2");
const client = Buffer.from(await clientBuild.outputs[0].arrayBuffer());
if (client.byteLength > 2_000) throw new Error(`Módulo R2 acima de 2 KB: ${client.byteLength}`);
const module = {
  file: "client.mjs",
  size: client.byteLength,
  name: `fixed-v1-${createHash("sha256").update(client).digest("hex")}.mjs`,
  etag: createHash("md5").update(client).digest("hex"),
};

if (await stat(output).catch(error => {
  if (error.code !== "ENOENT") throw error;
})) throw new Error(`Diretório já existe: ${output}`);

const temporary = await mkdtemp(`${output}.partial-`);
try {
  for (let pack = 0; pack < packCount; pack++) {
    const size = packSize(pack);
    const name = packName(pack);
    const hash = createHash("md5");
    const file = await open(join(temporary, name), "wx");
    const slots = widths.map(width => Buffer.alloc(width));
    try {
      for (let id = pack; id < partitionCount; id += packCount) {
        const digits = String(id).padStart(5, "0");
        const path = `${digits.slice(0, 3)}/${digits.slice(3)}.bin`;
        const contents = await Promise.all(bases.map(base => readFile(`data/exports/${base}-${month}/assets/${path}`)));
        for (const [base, bytes] of contents.entries()) {
          const slot = slots[base];
          if (bytes.length < 18 || bytes[0] !== 31 || bytes[1] !== 139) {
            throw new Error(`GZIP inválido: ${bases[base]}/${path}`);
          }
          checkNumericOrders(bytes, `${bases[base]}/${path}`);
          if (bytes.length > slot.length - headerSize) {
            throw new Error(`Bloco excedido: ${bases[base]}/${path} tem ${bytes.length} bytes, limite ${slot.length - headerSize}`);
          }
          maxGzip[base] = Math.max(maxGzip[base], bytes.length);
          slot.writeUInt32LE(bytes.length, 0);
          bytes.copy(slot, headerSize);
          slot.fill(0, headerSize + bytes.length);
          await file.writeFile(slot);
          hash.update(slot);
        }
      }
    } finally {
      await file.close();
    }
    objects.push({ file: name, name, size, etag: hash.digest("hex") });
    console.log(`Pacote ${name}: ${size} bytes`);
  }

  await writeFile(join(temporary, module.file), client);
  await writeFile(join(temporary, "publication.json"), JSON.stringify({ month, objects, module, maxGzip }));
  await rename(temporary, output);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
console.log(`Módulo: ${module.size} bytes. GZIP máximo por base: ${maxGzip.join(", ")} bytes.`);
