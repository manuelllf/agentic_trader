import { esRutaTraducible, quitarIdioma } from "./rutas";

export const LOCALES = ["es", "en"] as const;
export type Locale = typeof LOCALES[number];
export const CABECERA_IDIOMA_RUTA = "x-vennett-idioma";

export function idiomaDeRuta(ruta: string): Locale | null {
  return ruta === "/en" || ruta.startsWith("/en/") ? "en" : null;
}

export const LOCALE_COOKIE = "vennett_locale";
export const VISITOR_COOKIE = "vennett_visitor_locale";
export const LOCALE_CHANGED = "vennett-locale-changed";

export function normalizeLocale(value: string | null | undefined): Locale | null {
  const language = value?.trim().toLowerCase().split(/[-_]/)[0];
  return language === "es" || language === "en" ? language : null;
}

export function preferredLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const locale = normalizeLocale(language);
    if (locale) return locale;
  }
  return "es";
}

export function deviceLocale(languages: readonly string[] | undefined, language?: string): Locale {
  return preferredLocale(languages?.length ? languages : language ? [language] : []);
}

export function acceptLanguage(header: string | null | undefined): Locale {
  const candidates = (header ?? "").split(",").map((part, index) => {
    const [language, ...parameters] = part.trim().split(";");
    const parameter = parameters.find((item) => item.trim().startsWith("q="));
    const quality = parameter ? Number(parameter.trim().slice(2)) : 1;
    return { language, index, quality };
  }).filter(({ quality }) => Number.isFinite(quality) && quality > 0 && quality <= 1)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  return preferredLocale(candidates.map(({ language }) => language));
}

export function readCookie(name: string, cookies: string): string | null {
  const value = cookies.split(";").find((item) => item.trim().startsWith(`${name}=`));
  if (!value) return null;
  try { return decodeURIComponent(value.trim().slice(name.length + 1)); }
  catch { return null; }
}

export function browserLocale(): Locale {
  if (typeof document === "undefined") return "es";
  return normalizeLocale(readCookie(LOCALE_COOKIE, document.cookie))
    ?? deviceLocale(typeof navigator === "undefined" ? [] : navigator.languages, typeof navigator === "undefined" ? undefined : navigator.language);
}

export function localeTag(locale: string): "es-ES" | "en-US" {
  return normalizeLocale(locale) === "en" ? "en-US" : "es-ES";
}

// La elección hecha antes de entrar gana al idioma de la cuenta: el perfil puede venir de una vez anterior.
export function idiomaAlEntrar({ elegido, perfil, actual }: {
  elegido: Locale | null; perfil: Locale | null; actual: Locale;
}): { idioma: Locale; guardar: boolean; limpiar: boolean } {
  if (elegido) return { idioma: elegido, guardar: elegido !== perfil, limpiar: true };
  return { idioma: perfil ?? actual, guardar: false, limpiar: false };
}

// Lo que elige el visitante en el boletín o el críptico gana al idioma del dispositivo.
export function recordarIdioma(idioma: Locale): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE}=${idioma}; path=/; max-age=31536000; samesite=lax`;
}

// Páginas públicas con idioma fijo: sin /en son español, aunque el dispositivo esté en inglés.
// Sin redirección: el dispositivo solo sale en el aviso. /liga es una pantalla de la app y /planes queda fuera del plan.
const FUERA_DEL_IDIOMA_PUBLICO = ["/liga", "/planes"];
const BLOG_Y_CRIPTICO = /^\/(blog|criptico)(\/|$)/;

function rutaSinIdioma(ruta: string): string {
  const sinBarra = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  return quitarIdioma(sinBarra) || "/";
}

export function paginaPublicaIdioma(ruta: string): boolean {
  const base = rutaSinIdioma(ruta);
  if (FUERA_DEL_IDIOMA_PUBLICO.includes(base)) return false;
  return BLOG_Y_CRIPTICO.test(base) || esRutaTraducible(base);
}

// Las dos versiones de la página actual, para el selector EN|ES.
export function enlacesDeIdioma(ruta: string): Record<Locale, string> {
  const base = rutaSinIdioma(ruta);
  return { es: base, en: base === "/" ? "/en" : `/en${base}` };
}
