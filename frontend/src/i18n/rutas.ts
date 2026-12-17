// Páginas públicas que existen en los dos idiomas. El español vive en la ruta de siempre y el inglés en
// `/en/<ruta>`, que el middleware reescribe a la misma página con el idioma marcado. El blog y el críptico
// tienen sus propios ficheros en `/en`, así que no entran aquí.
import type { Locale } from "./locale";

export const RUTAS_CALCULADORAS = [
  "/calculadoras",
  "/calculadoras/interes-compuesto",
  "/calculadoras/ahorro-mensual-objetivo",
  "/calculadoras/fire",
  "/calculadoras/comisiones-fondos",
  "/calculadoras/rentabilidad-anualizada",
  "/calculadoras/activos",
] as const;

const TRADUCIBLES = [
  /^\/$/,
  /^\/(liga|como-funciona|entrar|registrar|recuperar|quienes-somos|politica-editorial|asistentes)$/,
  /^\/aprender(?:\/[a-z0-9-]+)?$/,
  /^\/estrategias(?:\/[a-z0-9-]+)?$/,
  /^\/calculadoras(?:\/(?:interes-compuesto|ahorro-mensual-objetivo|fire|comisiones-fondos|rentabilidad-anualizada|activos))?$/,
  /^\/legal\/[a-z-]+$/,
];

// Rutas públicas con slug propio en inglés: la española y la inglesa no comparten sufijo.
const RUTAS_EN_ESPECIALES: Record<string, string> = { "/asistentes": "/en/assistants" };

/** La ruta sin el prefijo de idioma: `/en` es la portada y `/en/liga` es `/liga`. */
export function quitarIdioma(ruta: string): string {
  if (ruta === "/en") return "/";
  if (ruta === "/en/assistants" || ruta === "/en/assistants/") return "/asistentes";
  return ruta.startsWith("/en/") ? ruta.slice(3) : ruta;
}

/** La ruta pública en inglés, respetando los slugs propios como `/en/assistants`. */
export function rutaEnIngles(ruta: string): string {
  const base = quitarIdioma(ruta);
  return RUTAS_EN_ESPECIALES[base] ?? (base === "/" ? "/en" : `/en${base}`);
}

/** Si la ruta (sin query ni fragmento, con o sin `/en`) es una página pública con versión en cada idioma. */
export function esRutaTraducible(ruta: string): boolean {
  const limpia = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  const base = quitarIdioma(limpia);
  const inglesa = RUTAS_EN_ESPECIALES[base];
  if ((limpia === "/en" || limpia.startsWith("/en/")) && inglesa && inglesa !== limpia) return false;
  return TRADUCIBLES.some(patron => patron.test(base));
}

function partir(href: string): [string, string] {
  const corte = href.search(/[?#]/);
  return corte === -1 ? [href, ""] : [href.slice(0, corte), href.slice(corte)];
}

/** La ruta de esa página en el idioma pedido, conservando query y fragmento; igual si no es traducible. */
export function rutaEnIdioma(href: string, idioma: Locale): string {
  const [ruta, resto] = partir(href);
  if (!ruta.startsWith("/") || !esRutaTraducible(ruta)) return href;
  const base = quitarIdioma(ruta);
  return `${idioma === "en" ? rutaEnIngles(base) : base}${resto}`;
}

/** Los pares de URLs absolutas de una página pública, para canonical, hreflang y sitemap. */
export function urlsDeIdiomas(origen: string, base: string): Record<Locale, string> {
  const ruta = quitarIdioma(base);
  return { es: `${origen}${ruta}`, en: `${origen}${rutaEnIngles(ruta)}` };
}
