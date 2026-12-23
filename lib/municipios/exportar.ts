import { Database } from "bun:sqlite";
import map from "./mapa.json";

const [source, dest] = Bun.argv.slice(2);
const db = new Database(source, { readonly: true });
const cities = new Map(Object.entries(map));
const result = Object.create(null);
for (const { code } of db.query<{ code: string }, []>(
  "SELECT printf('%04d', codigo) AS code FROM municipios ORDER BY codigo",
).all()) {
  const city = code === "9707"
    ? { nome: "Exterior", uf: null, ibge: null }
    : cities.get(code);
  if (!city || result[code]) throw Error("Código municipal ausente ou duplicado: " + code);
  result[code] = city;
}
db.close();
await Bun.write(dest, JSON.stringify(result) + "\n");
