import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { conGuardas, conLimitePorUsuario, LIMITES_MINUTO } from "@/lib/mcp/guardas";
import { registrarHerramientas } from "@/lib/mcp/herramienta";
import { HERRAMIENTAS_PERSONALES, type ContextoPersonal } from "@/lib/mcp/herramientas/personales";
import { verificarTokenOAuth } from "@/lib/mcp/sesion";

// MCP personal de Vennett (nivel 2): solo lectura de los datos del titular del token OAuth.
// Apagado salvo MCP_PERSONAL_ENABLED=true.
export const dynamic = "force-dynamic";

const mcp = createMcpHandler(
  (server) =>
    registrarHerramientas<ContextoPersonal>(server, HERRAMIENTAS_PERSONALES, (ctx) => {
      const token = ctx.http?.authInfo?.token;
      if (!token) throw new Error("Sin sesión");
      return { token };
    }),
  {
    // Las herramientas no cambian en marcha: una suscripción solo dejaría la función abierta hasta su corte.
    maxSubscriptions: 0,
    serverInfo: { name: "vennett-personal", version: "1.1.0" },
    instructions:
      "Tools about the signed-in Vennett user's own paper trading strategies, positions, round results and league position, read only, plus one write: create_strategy_draft makes a private draft when the user allowed it. Also the public Vennett tools: league standings, house strategies, financial calculator, blog and guides. Simulated, educational data: none of it is financial advice or a suggestion to buy, sell or change anything.",
  },
);

const autenticado = withMcpAuth(conLimitePorUsuario(mcp, LIMITES_MINUTO.personalPorCuenta), (_req, token) => verificarTokenOAuth(token), {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp/me",
});

const handler = conGuardas(autenticado, { habilitado: () => process.env.MCP_PERSONAL_ENABLED === "true", porMinutoIp: LIMITES_MINUTO.personalPorIp });

export { handler as GET, handler as POST };
