// Loopback benchmark for numeric December records. Not a full-release publisher.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { handler, openSnapshot } from "../server";

export function materialized(dir: string, format: string) {
  const [codec, , digits, kind] = format.split("-");
  const folder = join(dir, format);
  const files = readdirSync(folder).filter((f) => f.endsWith("data.sqlite"));
  const dictionary =
    codec === "dict" ? readFileSync(join(dir, "dict.bin")) : undefined;
  const connections: Database[] = [];
  function prepare(file: string) {
    const db = new Database(join(folder, file), { readonly: true });
    connections.push(db);
    db.exec(
      `PRAGMA query_only=ON; PRAGMA mmap_size=0; PRAGMA cache_size=-${Math.floor((144 * 1024) / files.length)}`,
    );
    return db.query<{ body: Uint8Array<ArrayBuffer> }, [number | string]>(
      "SELECT body FROM answers WHERE id=?",
    );
  }
  const queries = new Map(
    files.map((file) => [file.slice(0, +digits), prepare(file)]),
  );
  return {
    find(id: string) {
      if (!/^\d{14}$/.test(id)) return null;
      return (
        queries.get(id.slice(0, +digits))?.get(kind === "int" ? +id : id)
          ?.body ?? null
      );
    },
    close() {
      for (const db of connections) db.close();
    },
    render(body: Uint8Array<ArrayBuffer>, headers: HeadersInit, req: Request) {
      const h = new Headers(headers);
      h.set("Content-Type", "application/json;charset=utf-8");
      if (codec === "gz") {
        h.set("Vary", "Accept-Encoding");
        if (
          req.headers
            .get("Accept-Encoding")
            ?.split(",")
            .some((x) => x.trim().toLowerCase() === "gzip")
        )
          h.set("Content-Encoding", "gzip");
        else body = gunzipSync(body);
      } else if (codec === "dict") body = inflateRawSync(body, { dictionary });
      return new Response(body, { headers: h });
    },
  };
}

if (import.meta.main) {
  const [dir, format, source] = Bun.argv.slice(2);
  function create() {
    if (format === "live")
      return handler("2026-12", openSnapshot(source).find, 100000);
    const db = materialized(dir, format);
    return handler("2026-12", db.find, 100000, db.render);
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    development: false,
    fetch: create(),
  });
  console.log(server.url.href);
}
