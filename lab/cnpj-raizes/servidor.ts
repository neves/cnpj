import { validar } from "../../mise-tasks/cnpjs/buscar-bin";
import { abrirPersistente } from "./persistente";
import { statSync } from "node:fs";
const dir = process.env.XDG_RUNTIME_DIR;
if (!dir) throw Error("Defina XDG_RUNTIME_DIR");
const st = statSync(dir);
if (st.uid !== process.getuid?.() || st.mode & 0o077)
  throw Error("Diretório de execução não privado");
const inicio = Bun.nanoseconds();
const leitor = await abrirPersistente();
const unix = dir + "/cnpj-c032.sock";
const server = Bun.listen<string>({
  unix,
  socket: {
    open(s) {
      s.data = "";
      s.timeout(2);
    },
    timeout(s) {
      s.terminate();
    },
    data(s, buf) {
      s.data += buf.toString("latin1");
      if (s.data.length > 19) return void s.end("invalido\n");
      if (!s.data.includes("\n")) return;
      const v = s.data.slice(0, -1);
      const chave = /^\d{12}$/.test(v) ? Number(v) : validar(v);
      if (chave === null || !s.data.endsWith("\n"))
        return void s.end("invalido\n");
      s.end(JSON.stringify(leitor.consultar(chave)) + "\n");
    },
  },
});
console.log({ unix, ms: (Bun.nanoseconds() - inicio) / 1e6 });
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    server.stop(true);
    process.exit(0);
  });
