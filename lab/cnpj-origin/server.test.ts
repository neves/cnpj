import { expect, test } from "bun:test";
import { handler, openSnapshot } from "./server";

const base = "https://cnpj.example.org/v1/2026-12/";
const id = "00000000000191";
const req = (key = id, method = "GET") =>
  new Request(base + key + ".json", { method });

test("canonical URL, version, cache and public CORS", async () => {
  const serve = handler("2026-12", (cnpj) => ({ cnpj }));
  for (const key of [id, "00018415000273", "00000000E08G12"]) {
    const res = serve(req(key));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=31536000");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.has("Set-Cookie")).toBe(false);
    expect(await res.json()).toEqual({ cnpj: key });
  }
  expect(serve(req(id, "HEAD")).status).toBe(200);
});

test("invalid inputs, other versions and unsupported methods never hit SQLite", () => {
  let calls = 0;
  const serve = handler("2026-12", () => calls++);
  for (const request of [
    req("00000000000192"),
    req("00.000.000/0001-91"),
    req("00000000000000"),
    req("00000000e08g12"),
    req(id, "POST"),
    new Request(req().url + "?key=x"),
    new Request(req().url.replace("2026-12", "2026-11")),
    new Request(base + "foo"),
  ]) {
    const res = serve(request);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  }
  expect(calls).toBe(0);
});

test("absence, saturation and query failures have distinct uncached responses", async () => {
  const serve = handler("2026-12", () => null, 1);
  const missing = serve(req());
  expect(missing.status).toBe(404);
  const busy = serve(req());
  expect(busy.status).toBe(429);
  expect(busy.headers.get("Retry-After")).toBe("1");
  const unavailable = handler("2026-12", () => {
    throw Error("private exception");
  })(req());
  expect(unavailable.status).toBe(503);
  expect(await unavailable.text()).not.toContain("private");
  for (const res of [missing, busy, unavailable])
    expect(res.headers.get("Cache-Control")).toBe("no-store");
});

test.skipIf(!process.env.CNPJ_TEST_DECEMBER)(
  "December snapshot preserves orders and the full partner list",
  () => {
    const db = openSnapshot(process.env.CNPJ_TEST_DECEMBER!);
    try {
      expect(
        db.find("00018415000192")?.estabelecimento.identificador_matriz_filial,
      ).toBe("2");
      expect(
        db.find("00018415000273")?.estabelecimento.identificador_matriz_filial,
      ).toBe("1");
      expect(db.find("00000000E08G12")?.socios.length).toBe(41);
      expect(db.find("23989198000183")?.socios.length).toBe(2585);
      expect(db.find("00000000000192")).toBeNull();
      expect(db.find("99999999000191")).toBeNull();
      expect(db.find("00000000000191")?.descricoes.municipios).toBeDefined();
    } finally {
      db.close();
    }
  },
);
