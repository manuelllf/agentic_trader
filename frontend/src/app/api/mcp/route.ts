import { createMcpHandler } from "mcp-handler";
import { conGuardas, LIMITES_MINUTO } from "@/lib/mcp/guardas";
import { registrarHerramientas } from "@/lib/mcp/herramienta";
import { HERRAMIENTAS_PUBLICAS } from "@/lib/mcp/herramientas/publicas";

// MCP público de Vennett (nivel 1): solo lectura y sin cuenta. Apagado salvo MCP_PUBLIC_ENABLED=true.
export const dynamic = "force-dynamic";

const mcp = createMcpHandler(
  (server) => registrarHerramientas(server, HERRAMIENTAS_PUBLICAS, () => undefined),
  {
    // Las herramientas no cambian en marcha: una suscripción solo dejaría la función abierta hasta su corte.
    maxSubscriptions: 0,
    serverInfo: { name: "vennett-public", version: "1.0.0" },
    instructions:
      "Public, read-only tools for Vennett (vennett.app), a paper trading league and financial education site. Everything is simulated or educational and none of it is financial advice. Answers include a source_url with the page the data comes from.",
  },
);

const handler = conGuardas(mcp, { habilitado: () => process.env.MCP_PUBLIC_ENABLED === "true", porMinutoIp: LIMITES_MINUTO.publicoPorIp });

// Respuesta ligera en GET: este servidor sin estado no ofrece stream SSE (405 es válido según la spec MCP).
export function GET(): Response {
  if (process.env.MCP_PUBLIC_ENABLED !== "true") {
    return new Response("Not Found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }), {
    status: 405,
    headers: { Allow: "POST", "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export { handler as POST };
