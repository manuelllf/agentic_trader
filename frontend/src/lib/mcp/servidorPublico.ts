import { createMcpHandler } from "mcp-handler";
import { registrarHerramientas } from "./herramienta";
import { HERRAMIENTAS_PUBLICAS } from "./herramientas/publicas";

// Se crea al primer POST: cargar el SDK para un GET o con el servidor apagado es CPU sin uso.
export function crearServidorPublico() {
  return createMcpHandler(
    (server) => registrarHerramientas(server, HERRAMIENTAS_PUBLICAS, () => undefined),
    {
      maxSubscriptions: 0,
      serverInfo: { name: "vennett-public", version: "1.0.0" },
      instructions:
        "Public, read-only tools for Vennett (vennett.app), a paper trading league and financial education site. Everything is simulated or educational and none of it is financial advice. Answers include a source_url with the page the data comes from.",
    },
  );
}
