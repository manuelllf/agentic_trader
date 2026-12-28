// Procedencia del alta en memoria: sin cookies ni almacenamiento del navegador.
import { dejarPasar } from "@/lib/analitica";
import { fetchPrivado } from "@/lib/liga/avisoAal2";
import { deviceLocale, idiomaDeRuta, normalizeLocale, type Locale } from "@/i18n/locale";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const RUTA_RE = /^\/[a-z0-9/_-]{0,119}$/;
const REFERENTE_RE = /^[a-z0-9.-]{1,100}$/;
const UTM_RE = /^[a-z0-9._-]{1,60}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]{1,600}$/;

export type Procedencia = {
  plataforma: "web";
  idioma?: Locale;
  ruta?: string;
  referente?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
};

let capturada: Procedencia | null = null;

function limpiarRuta(ruta: unknown): string | undefined {
  if (typeof ruta !== "string") return undefined;
  const sinQuery = ruta.trim().split(/[?#]/)[0];
  if (!sinQuery.startsWith("/")) return undefined;
  const sinBarra = sinQuery.replace(/\/+$/, "") || "/";
  const publica = dejarPasar({ url: sinBarra }) !== null;
  const candidato = publica
    ? sinBarra.toLowerCase()
    : (() => {
        const primer = sinBarra.split("/").filter(Boolean)[0];
        return primer ? `/${primer.toLowerCase()}` : "/";
      })();
  return RUTA_RE.test(candidato) ? candidato : undefined;
}

function limpiarReferente(referente: unknown, hostActual?: string): string | undefined {
  if (typeof referente !== "string") return undefined;
  const texto = referente.trim();
  if (!texto) return undefined;
  if (texto.toLowerCase() === "interno") return "interno";
  let host: string;
  if (texto.includes("://")) {
    try {
      const url = new URL(texto);
      if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
      host = url.hostname.toLowerCase();
    } catch {
      return undefined;
    }
  } else {
    host = texto.toLowerCase();
  }
  const propio = hostActual?.trim().toLowerCase();
  if (host === "vennett.app" || host.endsWith(".vennett.app") || (propio && host === propio)) {
    return "interno";
  }
  return REFERENTE_RE.test(host) ? host : undefined;
}

function limpiarUtm(valor: unknown): string | undefined {
  if (typeof valor !== "string") return undefined;
  const limpio = valor.trim().toLowerCase();
  return UTM_RE.test(limpio) ? limpio : undefined;
}

export function limpiarProcedencia(entrada: unknown, hostActual?: string): Procedencia | null {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return null;
  const bruto = entrada as Record<string, unknown>;
  const resultado: Procedencia = { plataforma: "web" };
  const idioma = normalizeLocale(typeof bruto.idioma === "string" ? bruto.idioma : null);
  if (idioma) resultado.idioma = idioma;
  const ruta = limpiarRuta(bruto.ruta);
  if (ruta) resultado.ruta = ruta;
  const referente = limpiarReferente(bruto.referente, hostActual);
  if (referente) resultado.referente = referente;
  const source = limpiarUtm(bruto.utm_source);
  if (source) resultado.utm_source = source;
  const medium = limpiarUtm(bruto.utm_medium);
  if (medium) resultado.utm_medium = medium;
  const campaign = limpiarUtm(bruto.utm_campaign);
  if (campaign) resultado.utm_campaign = campaign;
  return resultado;
}

function idiomaActual(pathname: string): Locale {
  return idiomaDeRuta(pathname)
    ?? (typeof document !== "undefined" ? normalizeLocale(document.documentElement?.lang) : null)
    ?? deviceLocale(typeof navigator === "undefined" ? [] : navigator.languages,
      typeof navigator === "undefined" ? undefined : navigator.language);
}

/** Lee una sola vez la llegada al documento y la guarda solo en memoria. */
export function capturarProcedencia(): Procedencia | null {
  if (typeof window === "undefined") return null;
  if (capturada !== null) return { ...capturada };
  const params = new URLSearchParams(window.location.search);
  capturada = limpiarProcedencia({
    idioma: idiomaActual(window.location.pathname),
    ruta: window.location.pathname,
    referente: typeof document !== "undefined" ? document.referrer : undefined,
    utm_source: params.get("utm_source"),
    utm_medium: params.get("utm_medium"),
    utm_campaign: params.get("utm_campaign"),
  }, window.location.hostname);
  return capturada ? { ...capturada } : null;
}

export function leerProcedencia(): Procedencia | null {
  if (typeof window === "undefined") return null;
  return capturada !== null ? { ...capturada } : capturarProcedencia();
}

export function reiniciarProcedencia(): void {
  capturada = null;
}

export function codificarProcedencia(procedencia: Procedencia | null): string | null {
  const limpia = limpiarProcedencia(procedencia);
  if (!limpia) return null;
  const compacto: Record<string, string> = {};
  if (limpia.idioma) compacto.i = limpia.idioma;
  if (limpia.ruta) compacto.r = limpia.ruta;
  if (limpia.referente) compacto.f = limpia.referente;
  if (limpia.utm_source) compacto.s = limpia.utm_source;
  if (limpia.utm_medium) compacto.m = limpia.utm_medium;
  if (limpia.utm_campaign) compacto.c = limpia.utm_campaign;
  try {
    return btoa(JSON.stringify(compacto)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return null;
  }
}

export function decodificarProcedencia(de: string | null | undefined): Procedencia | null {
  if (typeof de !== "string" || !BASE64URL_RE.test(de)) return null;
  try {
    const base64 = de.replace(/-/g, "+").replace(/_/g, "/");
    const relleno = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
    const parsed: unknown = JSON.parse(atob(base64 + relleno));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    return limpiarProcedencia({
      idioma: obj.i,
      ruta: obj.r,
      referente: obj.f,
      utm_source: obj.s,
      utm_medium: obj.m,
      utm_campaign: obj.c,
    });
  } catch {
    return null;
  }
}

/** Construye la vuelta de OAuth conservando `next` y llevando la procedencia validada en `de`. */
export function urlVueltaAuth(origin: string, destino: string, procedencia?: Procedencia | null): string {
  const base = `${origin}/auth/callback?next=${encodeURIComponent(destino)}`;
  const de = codificarProcedencia(procedencia === undefined ? leerProcedencia() : procedencia);
  return de ? `${base}&de=${de}` : base;
}

/** Anota la procedencia tras entrar con Google; nunca lanza ni bloquea la entrada. */
export async function enviarProcedencia(procedencia: Procedencia | null, token?: string): Promise<void> {
  const limpia = limpiarProcedencia(procedencia);
  if (!limpia) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5_000);
  try {
    // La sesión se carga solo al enviar: la captura va en cada página pública y no debe arrastrar Supabase.
    const jwt = token || (await (await import("./supabase")).tokenSesion(ctrl.signal))?.token;
    if (!jwt) return;
    await fetchPrivado(`${API}/liga/yo/procedencia`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${jwt}`,
      },
      body: JSON.stringify(limpia),
      cache: "no-store",
      keepalive: true,
      signal: ctrl.signal,
    });
  } catch {
    // La medición nunca puede impedir entrar o crear la cuenta.
  } finally {
    clearTimeout(timer);
  }
}
