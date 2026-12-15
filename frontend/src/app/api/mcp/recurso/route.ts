import { metadataCorsOptionsRequestHandler, protectedResourceHandler } from "mcp-handler";
import { emisorSupabase } from "@/lib/mcp/sesion";
import { URL_PUBLICA } from "@/lib/sitio";

// Metadatos del recurso protegido (RFC 9728): dicen a los asistentes qué servidor de
// autorización (Supabase Auth) emite los tokens del MCP personal.
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const emisor = emisorSupabase();
  if (process.env.MCP_PERSONAL_ENABLED !== "true" || !emisor) return new Response("Not Found\n", { status: 404 });
  return protectedResourceHandler({ authServerUrls: [emisor], resourceUrl: `${URL_PUBLICA}/api/mcp/me` })(request);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
