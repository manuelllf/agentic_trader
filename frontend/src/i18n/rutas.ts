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

const SEGMENTOS_ES_EN: Record<string, string> = {
  "como-funciona": "how-it-works",
  entrar: "sign-in",
  registrar: "sign-up",
  recuperar: "recover",
  "quienes-somos": "about-us",
  "politica-editorial": "editorial-policy",
  contacto: "contact",
  aprender: "learn",
  estrategias: "strategies",
  calculadoras: "calculators",
  screener: "screener",
};

const CALCULADORAS_ES_EN: Record<string, string> = {
  "interes-compuesto": "compound-interest",
  "ahorro-mensual-objetivo": "monthly-savings-goal",
  "comisiones-fondos": "fund-fees",
  "rentabilidad-anualizada": "annualized-return",
  activos: "assets",
};

const PANTALLAS_ES_EN: Record<string, string> = {
  "semiconductores-baratas-sector": "cheapest-semiconductor-stocks-vs-sector",
  "software-infravalorado-por-per": "undervalued-software-stocks-by-pe",
  "salud-infravalorada": "undervalued-healthcare-stocks",
  "industriales-infravaloradas": "undervalued-industrial-stocks",
  "energia-infravalorada": "undervalued-energy-stocks",
  "financieras-infravaloradas": "undervalued-financial-stocks",
  "acciones-per-bajo-eeuu": "low-pe-us-stocks",
  "alta-rentabilidad-baja-deuda": "high-roe-low-debt-us-stocks",
  "pequenas-rentables": "profitable-small-cap-stocks",
  "medianas-de-calidad": "high-quality-mid-cap-stocks",
  "per-bajo-margen-alto": "low-pe-high-margin-stocks",
  "crecimiento-rapido-rentable": "fast-growing-profitable-us-stocks",
  "mucho-caja-poca-deuda": "cash-rich-low-debt-stocks",
  "mejores-sp500": "top-rated-sp500-stocks",
  "peores-sp500": "lowest-rated-sp500-stocks",
  "mayores-subidas-nota-mes": "biggest-score-upgrades-this-month",
  "mayores-bajadas-nota-mes": "biggest-score-downgrades-this-month",
  "mas-usadas-estrategias-vennett": "most-used-stocks-in-vennett-strategies",
};

const LEGAL_ES_EN: Record<string, string> = {
  aviso: "notice",
  privacidad: "privacy",
  terminos: "terms",
  "borrar-cuenta": "delete-account",
};

const GUIAS_ES_EN: Record<string, string> = {
  "que-es-vennett": "what-is-vennett",
  "crear-tu-estrategia": "create-your-strategy",
  "que-pasa-al-cierre": "what-happens-at-close",
  "leer-la-clasificacion": "reading-the-standings",
  "comparar-cartera-con-el-sp-500": "compare-portfolio-with-the-sp-500",
  "que-es-el-paper-trading": "what-is-paper-trading",
  "leer-un-10-q": "reading-a-10-q",
  "que-es-el-interes-compuesto": "what-is-compound-interest",
  "que-son-las-comisiones-de-un-fondo": "what-are-fund-fees",
  "rentabilidad-anualizada-que-es": "what-is-annualized-return",
  "que-es-la-regla-del-4": "what-is-the-4-percent-rule",
  "que-es-la-capitalizacion-bursatil": "what-is-market-capitalization",
  "etf-o-fondo-de-inversion": "etf-or-mutual-fund",
  "que-es-la-diversificacion": "what-is-diversification",
  "que-es-el-per": "what-is-the-pe-ratio",
  "per-trailing-y-forward": "trailing-and-forward-pe",
  "dividendos-o-recompras-de-acciones": "dividends-or-share-buybacks",
  "que-es-el-drawdown": "what-is-drawdown",
  "que-es-un-stop-loss": "what-is-a-stop-loss",
  "que-es-mcp": "what-is-mcp",
};

const ESTRATEGIAS_ES_EN: Record<string, string> = {
  "alpha-agente-ia": "alpha-ai-agent",
  "omega-caidas-fuertes": "omega-sharp-drops",
  "lambda-puntuacion": "lambda-score",
  "estrategia-calidad": "strategy-quality",
  "estrategia-maduros": "strategy-mature",
  "estrategia-dividendo": "strategy-dividend",
  "estrategia-crecimiento": "strategy-growth",
  "estrategia-balance": "strategy-balance",
  "estrategia-castigadas": "strategy-punished",
  "estrategia-pequenas": "strategy-small",
  "estrategia-defensivas": "strategy-defensive",
};

function invertir(mapa: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(mapa).map(([es, en]) => [en, es]));
}

const SEGMENTOS_EN_ES = invertir(SEGMENTOS_ES_EN);
const CALCULADORAS_EN_ES = invertir(CALCULADORAS_ES_EN);
const PANTALLAS_EN_ES = invertir(PANTALLAS_ES_EN);
const LEGAL_EN_ES = invertir(LEGAL_ES_EN);
const GUIAS_EN_ES = invertir(GUIAS_ES_EN);
const ESTRATEGIAS_EN_ES = invertir(ESTRATEGIAS_ES_EN);

const TRADUCIBLES = [
  /^\/$/,
  /^\/(liga|como-funciona|entrar|registrar|recuperar|quienes-somos|politica-editorial|contacto|mcp)$/,
  /^\/aprender(?:\/[a-z0-9-]+)?$/,
  /^\/estrategias(?:\/[a-z0-9-]+)?$/,
  /^\/calculadoras(?:\/(?:interes-compuesto|ahorro-mensual-objetivo|fire|comisiones-fondos|rentabilidad-anualizada|activos))?$/,
  /^\/screener(?:\/[a-z0-9-]+)?$/,
  /^\/legal\/[a-z-]+$/,
];

function traducirRuta(ruta: string, traducir: (limpia: string) => string): string {
  const [sinMd, md] = ruta.endsWith(".md") ? [ruta.slice(0, -3), ".md"] : [ruta, ""];
  const conBarra = sinMd.length > 1 && sinMd.endsWith("/");
  const limpia = conBarra ? sinMd.replace(/\/+$/, "") || "/" : sinMd;
  const traducida = traducir(limpia);
  return `${traducida}${conBarra ? "/" : ""}${md}`;
}

function esAInglesBase(ruta: string): string {
  if (ruta === "/") return "/";
  const partes = ruta.split("/").filter(Boolean);
  const [primero, segundo, tercero] = partes;
  if (partes.length === 1) {
    const segmento = SEGMENTOS_ES_EN[primero];
    return segmento ? `/${segmento}` : ruta;
  }
  if (partes.length === 2) {
    switch (primero) {
      case "aprender": return `/learn/${GUIAS_ES_EN[segundo] ?? segundo}`;
      case "estrategias": return `/strategies/${ESTRATEGIAS_ES_EN[segundo] ?? segundo}`;
      case "calculadoras": return `/calculators/${CALCULADORAS_ES_EN[segundo] ?? segundo}`;
      case "screener": return `/screener/${PANTALLAS_ES_EN[segundo] ?? segundo}`;
      case "legal": return `/legal/${LEGAL_ES_EN[segundo] ?? segundo}`;
      case "blog": return segundo === "boletin" ? "/blog/newsletter" : ruta;
      case "criptico":
        if (segundo === "archivo") return "/criptico/archive";
        if (segundo === "baja") return "/criptico/unsubscribe";
        if (segundo === "confirmar") return "/criptico/confirm";
        return ruta;
      default: return ruta;
    }
  }
  if (partes.length === 3 && primero === "blog" && segundo === "boletin") {
    if (tercero === "baja") return "/blog/newsletter/unsubscribe";
    if (tercero === "confirmar") return "/blog/newsletter/confirm";
  }
  return ruta;
}

function inglesAEsBase(ruta: string): string {
  if (ruta === "/") return "/";
  const partes = ruta.split("/").filter(Boolean);
  const [primero, segundo, tercero] = partes;
  if (partes.length === 1) {
    const segmento = SEGMENTOS_EN_ES[primero];
    return segmento ? `/${segmento}` : ruta;
  }
  if (partes.length === 2) {
    switch (primero) {
      case "learn": return `/aprender/${GUIAS_EN_ES[segundo] ?? segundo}`;
      case "strategies": return `/estrategias/${ESTRATEGIAS_EN_ES[segundo] ?? segundo}`;
      case "calculators": return `/calculadoras/${CALCULADORAS_EN_ES[segundo] ?? segundo}`;
      case "screener": return `/screener/${PANTALLAS_EN_ES[segundo] ?? segundo}`;
      case "legal": return `/legal/${LEGAL_EN_ES[segundo] ?? segundo}`;
      case "blog": return segundo === "newsletter" ? "/blog/boletin" : ruta;
      case "criptico":
        if (segundo === "archive") return "/criptico/archivo";
        if (segundo === "unsubscribe") return "/criptico/baja";
        if (segundo === "confirm") return "/criptico/confirmar";
        return ruta;
      default: return ruta;
    }
  }
  if (partes.length === 3 && primero === "blog" && segundo === "newsletter") {
    if (tercero === "unsubscribe") return "/blog/boletin/baja";
    if (tercero === "confirm") return "/blog/boletin/confirmar";
  }
  return ruta;
}

/** La ruta sin el prefijo de idioma: `/en` es la portada y `/en/liga` es `/liga`. */
export function quitarIdioma(ruta: string): string {
  if (ruta === "/en") return "/";
  return ruta.startsWith("/en/") ? traducirRuta(ruta.slice(3), inglesAEsBase) : ruta;
}

/** La ruta pública en inglés: `/liga` pasa a `/en/liga` y la portada a `/en`. */
export function rutaEnIngles(ruta: string): string {
  const base = quitarIdioma(ruta);
  if (base === "/") return "/en";
  return `/en${traducirRuta(base, esAInglesBase)}`;
}

/** Si la ruta (sin query ni fragmento, con o sin `/en`) es una página pública con versión en cada idioma. */
export function esRutaTraducible(ruta: string): boolean {
  const limpia = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  const base = quitarIdioma(limpia);
  return TRADUCIBLES.some(patron => patron.test(base));
}

/** La forma canónica en inglés si la ruta `/en` antigua debe redirigirse; null si ya es canónica o no aplica. */
export function rutaCanonicaEnIngles(ruta: string): string | null {
  if (ruta === "/en" || !ruta.startsWith("/en/")) return null;
  const sinBarra = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  const esMd = sinBarra.endsWith(".md");
  const sinMd = esMd ? sinBarra.slice(0, -3) : sinBarra;
  const base = quitarIdioma(sinMd);
  const renombrada = /^\/blog\/boletin(?:\/(?:baja|confirmar))?$/.test(base)
    || /^\/criptico\/(?:archivo|baja|confirmar)$/.test(base);
  if (!esRutaTraducible(sinMd) && !renombrada) return null;
  const canonica = rutaEnIngles(base);
  if (canonica === sinMd) return null;
  return esMd ? `${canonica}.md` : canonica;
}

/** La forma canónica española si un slug en inglés se pide bajo `/screener/`; null si ya es canónica o no aplica. */
export function rutaCanonicaScreener(ruta: string): string | null {
  const coincidencia = /^\/screener\/([a-z0-9-]+)$/.exec(ruta);
  if (!coincidencia) return null;
  const slugEs = PANTALLAS_EN_ES[coincidencia[1]];
  return slugEs ? `/screener/${slugEs}` : null;
}

/** Separa la ruta de su query o fragmento: las tablas de traducción solo entienden la ruta. */
export function partir(href: string): [string, string] {
  const corte = href.search(/[?#]/);
  return corte === -1 ? [href, ""] : [href.slice(0, corte), href.slice(corte)];
}

const BLOG_Y_CRIPTICO = /^\/(blog|criptico)(\/|$)/;

/** La ruta de esa página en el idioma pedido, conservando query y fragmento; igual si no tiene versión en el otro idioma.
 * El blog y el críptico entran aquí aunque no estén en `TRADUCIBLES`: tienen fichero propio en `/en`, pero enlazarlos igual. */
export function rutaEnIdioma(href: string, idioma: Locale): string {
  const [ruta, resto] = partir(href);
  if (!ruta.startsWith("/")) return href;
  const base = quitarIdioma(ruta);
  if (!esRutaTraducible(base) && !BLOG_Y_CRIPTICO.test(base)) return href;
  return `${idioma === "en" ? rutaEnIngles(base) : base}${resto}`;
}

/** Los pares de URLs absolutas de una página pública, para canonical, hreflang y sitemap. */
export function urlsDeIdiomas(origen: string, base: string): Record<Locale, string> {
  const ruta = quitarIdioma(base);
  return { es: `${origen}${ruta}`, en: `${origen}${rutaEnIngles(ruta)}` };
}
