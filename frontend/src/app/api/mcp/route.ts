import { createMcpHandler } from "mcp-handler";
import { conGuardas, LIMITES_MINUTO } from "@/lib/mcp/guardas";
import { registrarHerramientas } from "@/lib/mcp/herramienta";
import { HERRAMIENTAS_PUBLICAS } from "@/lib/mcp/herramientas/publicas";

// MCP público de Vennett (nivel 1): solo lectura y sin cuenta. Apagado salvo MCP_PUBLIC_ENABLED=true.
export const dynamic = "force-dynamic";

const mcp = createMcpHandler(
  (server) => registrarHerramientas(server, HERRAMIENTAS_PUBLICAS, () => undefined),
  {
    serverInfo: { name: "vennett-public", version: "1.0.0" },
    instructions:
      "Public, read-only tools for Vennett (vennett.app), a paper trading league and financial education site. Everything is simulated or educational and none of it is financial advice. Answers include a source_url with the page the data comes from.",
  },
);

const handler = conGuardas(mcp, { habilitado: () => process.env.MCP_PUBLIC_ENABLED === "true", porMinutoIp: LIMITES_MINUTO.publicoPorIp });

export { handler as GET, handler as POST };
