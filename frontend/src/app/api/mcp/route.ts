import { conGuardas, LIMITES_MINUTO, type Manejador } from "@/lib/mcp/guardas";

// MCP público de Vennett (nivel 1): solo lectura y sin cuenta. Apagado salvo MCP_PUBLIC_ENABLED=true.
export const dynamic = "force-dynamic";

// El servidor MCP se carga una sola vez por instancia, solo cuando llega un POST que pasa las guardas.
let promesaServidor: Promise<Manejador> | undefined;
function cargarServidor(): Promise<Manejador> {
  // Si la carga falla se olvida la promesa: la siguiente petición lo reintenta en vez de fallar siempre.
  promesaServidor ??= import("@/lib/mcp/servidorPublico")
    .then((modulo) => modulo.crearServidorPublico())
    .catch((error: unknown) => {
      promesaServidor = undefined;
      throw error;
    });
  return promesaServidor;
}

const handler = conGuardas(
  async (request) => (await cargarServidor())(request),
  { habilitado: () => process.env.MCP_PUBLIC_ENABLED === "true", porMinutoIp: LIMITES_MINUTO.publicoPorIp },
);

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
