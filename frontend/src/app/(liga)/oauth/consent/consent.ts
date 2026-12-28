import { codificarDestino, destinoSeguro } from "@/lib/liga/supabase";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";

const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Accepts only https URLs or local http URLs, rejecting unsafe schemes and userinfo. */
export function urlRedireccionSegura(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url.href;
    if (url.protocol === "http:" && HOSTS_LOCALES.has(url.hostname)) return url.href;
    return null;
  } catch {
    return null;
  }
}

/** Extracts the host (with port if present) from a redirect URI for display. */
export function hostDeRedireccion(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    return new URL(raw).host || null;
  } catch {
    return null;
  }
}

/** Builds the login URL preserving a validated same-origin return path to this consent page. */
export function rutaLoginConRetorno(authorizationId: string, idioma: Locale = "es"): string {
  const retorno = destinoSeguro(
    codificarDestino(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`),
    "/oauth/consent",
  );
  return rutaEnIdioma(`/entrar?next=${encodeURIComponent(retorno)}`, idioma);
}

/** E4: consentir un asistente exige la sesión ya en aal2 si la cuenta tiene factor. */
export function debePedirCodigo(
  actual: string | null | undefined,
  siguiente: string | null | undefined,
): boolean {
  return siguiente === "aal2" && actual !== "aal2";
}

export function esErrorSesion(error: { name?: string; status?: number } | null | undefined): boolean {
  return error?.name === "AuthSessionMissingError" || error?.status === 401;
}

export function esErrorRed(error: { name?: string; status?: number } | null | undefined): boolean {
  return error?.name === "AuthRetryableFetchError" || error?.status === 0;
}
