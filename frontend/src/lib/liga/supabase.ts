// Cliente de Supabase Auth, solo en el navegador. La API es FastAPI: aquí solo hay cuentas y
// sesión, nunca lecturas de tablas.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { borrarCalientePrivado } from "./cache";
import { useSyncExternalStore } from "react";
import { irAPagina } from "@/lib/navegar";
import { browserLocale, idiomaDeRuta } from "@/i18n/locale";
import { quitarIdioma, rutaEnIdioma } from "@/i18n/rutas";
import { borrarEnlaceRecuperacion } from "@/lib/liga/enlaceRecuperacion";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const CLAVE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let cliente: SupabaseClient | null | undefined;

/** null sin las variables de entorno: sin cuentas, el resto de la web sigue funcionando. */
export function supabase(): SupabaseClient | null {
  if (typeof window === "undefined") return null;
  if (cliente === undefined) {
    cliente = URL && CLAVE
      ? createClient(URL, CLAVE, {
          // PKCE: la vuelta de Google, del enlace al correo o de la recuperación llega con `?code=`
          // y la página `auth/callback` lo cambia por sesión.
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
            flowType: "pkce", storageKey: "liguilla-sesion" },
        })
      : null;
  }
  return cliente;
}

/** Para pintar: `undefined` hasta montar, igual que en el servidor, así la hidratación cuadra. */
export function useSupabase(): SupabaseClient | null | undefined {
  // El cliente es único por navegador (ver `supabase()`): en el servidor y en la hidratación, `undefined`.
  return useSyncExternalStore<SupabaseClient | null | undefined>(sinSuscripcion, supabase, () => undefined);
}

const sinSuscripcion = () => () => {};

function aalDe(token: string): string {
  try {
    const cuerpo = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(cuerpo)) as { aal?: string }).aal ?? "aal1";
  } catch {
    return "aal1";
  }
}

/** Token de la sesión (ya refrescado si hacía falta) y su nivel. Solo para elegir qué mandar:
 *  quien decide es el backend. */
export async function tokenSesion(signal?: AbortSignal): Promise<{ token: string; aal: string; uid: string } | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data } = await new Promise<Awaited<ReturnType<typeof sb.auth.getSession>>>((resolve, reject) => {
    const abortar = () => reject(new DOMException("Sesión cancelada", "AbortError"));
    if (signal?.aborted) { abortar(); return; }
    signal?.addEventListener("abort", abortar, { once: true });
    sb.auth.getSession().then(resolve, reject).finally(() => signal?.removeEventListener("abort", abortar));
  });
  const token = data.session?.access_token;
  return token ? { token, aal: aalDe(token), uid: data.session!.user.id } : null;
}

/** El servidor rechazó el token (caducado o revocado): se cierra la sesión local y se lleva a
 *  entrar, para volver después a donde se estaba. En la propia pantalla de entrar no hace nada. */
export async function sesionCaducada(): Promise<void> {
  if (typeof window === "undefined") return;
  const aqui = window.location.pathname + window.location.search;
  if (quitarIdioma(window.location.pathname) === "/entrar") return;
  try {
    await supabase()?.auth.signOut();
    borrarCalientePrivado();
  } catch {
    // Sin red o sin sesión que cerrar: se va a entrar igualmente.
  }
  borrarEnlaceRecuperacion();
  const idioma = idiomaDeRuta(window.location.pathname) ?? browserLocale();
  irAPagina(rutaEnIdioma(`/entrar?next=${encodeURIComponent(aqui)}`, idioma));
}

const CONSULTA =
  "(?:[A-Za-z0-9._~:/?@!$&'()*+,;=\\[\\]-]|%(?:[2-6][0-9A-Fa-f]|7[0-9A-Ea-e]|[89A-Fa-f][0-9A-Fa-f]))*";
const DESTINO_RE = new RegExp(
  `^/(?:(?!\\.)[A-Za-z0-9._~-]+(?:/(?!\\.)[A-Za-z0-9._~-]+)*/?)?(?:\\?${CONSULTA})?(?:#${CONSULTA})?$`,
);

/** Solo rutas propias, para que `?next=` no pueda mandar a otra web. Misma regex que
 *  `_destino_seguro` en backend (tabla compartida en los tests de ambos lados). */
export function destinoSeguro(next: string | null, porDefecto = "/liga"): string {
  if (!next || [...next].length > 512 || !DESTINO_RE.test(next)) return porDefecto;
  // Además de la lista blanca, se resuelve sobre un origen falso: lo admitido tiene que
  // seguir en ese origen también al resolverlo otra vez (defensa de la versión anterior).
  try {
    const url = new globalThis.URL(next, "https://origen.invalido");
    if (url.origin !== "https://origen.invalido") return porDefecto;
    const otraVez = new globalThis.URL(url.pathname + url.search + url.hash,
      "https://origen.invalido");
    if (otraVez.origin !== "https://origen.invalido" || otraVez.pathname.startsWith("//")) {
      return porDefecto;
    }
    const decodificado = decodeURIComponent(url.pathname);
    if (/[\s\\]/.test(decodificado[1] ?? "") || decodificado.startsWith("//")
      || decodificado.startsWith("/\\")) {
      return porDefecto;
    }
  } catch {
    return porDefecto;
  }
  return next;
}

/** Codifica espacios y no ASCII antes de la comprobación (la idea llega en crudo),
 *  sin volver a codificar los `%XX` ya válidos que trae la URL. */
export function codificarDestino(next: string | null): string | null {
  if (next === null) return null;
  try {
    return next
      .split(/(%(?:[0-9A-Fa-f]{2}))/g)
      .map((parte) => (parte.startsWith("%") && parte.length === 3 ? parte : encodeURI(parte)))
      .join("");
  } catch {
    return null;
  }
}
