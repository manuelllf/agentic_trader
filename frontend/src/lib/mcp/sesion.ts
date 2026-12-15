// Verificación del token OAuth que Supabase Auth entrega a los asistentes de IA (MCP personal).
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type ClavesJwt = JWTVerifyGetKey;

/** Datos de Supabase del despliegue; null sin las variables: el MCP personal no puede funcionar. */
export function emisorSupabase(): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base ? `${base.replace(/\/$/, "")}/auth/v1` : null;
}

let clavesRemotas: ClavesJwt | undefined;

function clavesPorDefecto(emisor: string): ClavesJwt {
  clavesRemotas ??= createRemoteJWKSet(new URL(`${emisor}/.well-known/jwks.json`), { cooldownDuration: 60_000, cacheMaxAge: 3_600_000 });
  return clavesRemotas;
}

/**
 * Firma ES256, emisor, audiencia y caducidad, como el backend. Solo vale un token de cliente
 * OAuth (lleva `client_id`): la sesión del navegador no entra por aquí.
 */
export async function verificarTokenOAuth(
  token: string | undefined,
  { emisor = emisorSupabase(), claves }: { emisor?: string | null; claves?: ClavesJwt } = {},
): Promise<AuthInfo | undefined> {
  if (!token || !emisor) return undefined;
  try {
    const { payload } = await jwtVerify(token, claves ?? clavesPorDefecto(emisor), {
      issuer: emisor,
      audience: "authenticated",
      algorithms: ["ES256"],
      clockTolerance: 30,
    });
    const clientId = payload.client_id;
    if (typeof clientId !== "string" || typeof payload.sub !== "string" || payload.role !== "authenticated") return undefined;
    const scope = typeof payload.scope === "string" ? payload.scope : "";
    return { token, clientId, scopes: scope.split(" ").filter(Boolean), expiresAt: payload.exp, extra: { sub: payload.sub } };
  } catch {
    return undefined;
  }
}

export function sujetoDe(info: AuthInfo | undefined): string | null {
  const sub = info?.extra?.sub;
  return typeof sub === "string" ? sub : null;
}
