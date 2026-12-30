import { conGuardas, LIMITES_MINUTO, type Manejador } from "@/lib/mcp/guardas";

// MCP personal de Vennett (nivel 2): solo lectura de los datos del titular del token OAuth.
// Apagado salvo MCP_PERSONAL_ENABLED=true.
export const dynamic = "force-dynamic";

// El servidor MCP se carga una sola vez por instancia, solo cuando llega una petición que pasa las guardas.
let promesaServidor: Promise<Manejador> | undefined;
function cargarServidor(): Promise<Manejador> {
  // Si la carga falla se olvida la promesa: la siguiente petición lo reintenta en vez de fallar siempre.
  promesaServidor ??= import("@/lib/mcp/servidorPersonal")
    .then((modulo) => modulo.crearServidorPersonal())
    .catch((error: unknown) => {
      promesaServidor = undefined;
      throw error;
    });
  return promesaServidor;
}

const handler: Manejador = conGuardas(
  async (request) => (await cargarServidor())(request),
  { habilitado: () => process.env.MCP_PERSONAL_ENABLED === "true", porMinutoIp: LIMITES_MINUTO.personalPorIp },
);

export { handler as GET, handler as POST };
