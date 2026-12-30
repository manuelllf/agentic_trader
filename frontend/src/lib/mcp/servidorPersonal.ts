import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { conLimitePorUsuario, LIMITES_MINUTO } from "./guardas";
import { registrarHerramientas } from "./herramienta";
import { HERRAMIENTAS_PERSONALES, type ContextoPersonal } from "./herramientas/personales";
import { verificarTokenOAuth } from "./sesion";

// Se crea al primer uso: sin petición no se carga el SDK, y ningún dato de usuario se guarda entre peticiones.
export function crearServidorPersonal() {
  const mcp = createMcpHandler(
    (server) =>
      registrarHerramientas<ContextoPersonal>(server, HERRAMIENTAS_PERSONALES, (ctx) => {
        const token = ctx.http?.authInfo?.token;
        if (!token) throw new Error("Sin sesión");
        return { token };
      }),
    {
      maxSubscriptions: 0,
      serverInfo: { name: "vennett-personal", version: "1.1.0" },
      instructions:
        "Tools about the signed-in Vennett user's own paper trading strategies, positions, round results and league position, read only, plus one write: create_strategy_draft makes a private draft when the user allowed it. Also the public Vennett tools: league standings, house strategies, financial calculator, blog and guides. Simulated, educational data: none of it is financial advice or a suggestion to buy, sell or change anything.",
    },
  );
  return withMcpAuth(conLimitePorUsuario(mcp, LIMITES_MINUTO.personalPorCuenta), (_req, token) => verificarTokenOAuth(token), {
    required: true,
    resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp/me",
  });
}
