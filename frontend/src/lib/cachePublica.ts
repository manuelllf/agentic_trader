// Lista blanca de páginas públicas cacheables en la CDN de Vercel y sus TTL.
// Se usa desde next.config.ts y proxy.ts; solo imports relativos sin dependencias de runtime.
import { GUIAS, GUIAS_GENERALES } from "../app/(liga)/aprender/guias";
import { ESTRATEGIAS_CASA } from "../app/(liga)/estrategias/casas";
import estilosJson from "../app/(liga)/estrategias/estilos.json";
import { PANTALLAS } from "../app/(liga)/pantallas/catalogo";
import { RUTAS_CALCULADORAS, rutaEnIngles } from "../i18n/rutas";

export const PARAM_IDIOMA_REWRITE = "_idioma";
export const CACHE_CONTROL_PUBLICA = "public, max-age=0, must-revalidate";

export type ReglaCacheConfig = {
  source: string;
  missing: { type: "header"; key: string }[];
  headers: { key: string; value: string }[];
};

const TTL_ESTATICA = 86400;
const TTL_DINAMICA = 3600;
const TTL_CRIPTICO_HOY = 300;
// Los hijos de cuenta con formularios personales no entran. Carcasa: HTML sin datos personales (solo esqueleto e idioma), TTL corto.
const TTL_CASCARA = 60;

const CASCARAS_EXACTAS = new Set([
  "/liga", "/mias", "/privadas", "/cuenta", "/cuenta/avisos", "/cuenta/asistentes",
]);

const CASCARAS_DINAMICAS: { patron: RegExp }[] = [
  { patron: /^\/privadas\/[^/]+$/ },
  { patron: /^\/ficha\/[^/]+$/ },
];

/** Pantallas de la app cuyo HTML puede vivir en la CDN: sin datos, solo la carcasa. */
export function esCascaraApp(ruta: string): boolean {
  const limpia0 = normalizar(ruta);
  const limpia = limpia0 === "/en" ? "/" : limpia0.startsWith("/en/") ? limpia0.slice(3) : limpia0;
  if (CASCARAS_EXACTAS.has(limpia)) return true;
  return CASCARAS_DINAMICAS.some((r) => r.patron.test(limpia));
}

const RUTAS_ESTATICAS_ES = [
  "/legal/aviso",
  "/legal/privacidad",
  "/legal/terminos",
  "/legal/cookies",
  "/legal/borrar-cuenta",
  "/quienes-somos",
  "/politica-editorial",
  "/contacto",
  "/mcp",
  // g8 lee activosDisponibles() y se queda en el grupo de 3600.
  ...GUIAS_GENERALES.filter((g) => g.clave !== "g8").map((g) => `/aprender/${g.slug}`),
];

const RUTAS_DINAMICAS_ES = [
  "/",
  "/como-funciona",
  "/aprender",
  ...GUIAS.map((g) => `/aprender/${g.slug}`),
  "/aprender/comparar-cartera-con-el-sp-500",
  ...RUTAS_CALCULADORAS,
  "/estrategias",
  ...ESTRATEGIAS_CASA.map((e) => `/estrategias/${e.slug}`),
  ...estilosJson.map((e) => `/estrategias/estrategia-${e.clave}`),
  "/screener",
];

function paresIdioma(rutasEs: readonly string[], ttl: number): [string, number][] {
  const pares: [string, number][] = [];
  for (const es of rutasEs) {
    pares.push([es, ttl], [rutaEnIngles(es), ttl]);
  }
  return pares;
}

const EXACTAS = new Map<string, number>([
  ...paresIdioma(RUTAS_ESTATICAS_ES, TTL_ESTATICA),
  ...paresIdioma(RUTAS_DINAMICAS_ES, TTL_DINAMICA),
  ...PANTALLAS.flatMap((p): [string, number][] => [
    [`/screener/${p.slug}`, TTL_DINAMICA],
    [`/en/screener/${p.slugEn}`, TTL_DINAMICA],
  ]),
  ["/blog", TTL_DINAMICA],
  ["/en/blog", TTL_DINAMICA],
  ["/criptico/archivo", TTL_DINAMICA],
  ["/en/criptico/archive", TTL_DINAMICA],
  ["/criptico", TTL_CRIPTICO_HOY],
  ["/en/criptico", TTL_CRIPTICO_HOY],
]);

// Dinámicas con TTL 3600: el blog devuelve 200 en error y el críptico añade detalle y media después.
const DINAMICAS: { source: string; patron: RegExp; ttl: number }[] = [
  {
    source: "/blog/:slug((?!boletin$)(?!.*\\.md$)[^/]+)",
    patron: /^\/blog\/(?!boletin$)(?!.*\.md$)[^/]+$/,
    ttl: TTL_DINAMICA,
  },
  {
    source: "/en/blog/:slug((?!newsletter$)(?!boletin$)(?!.*\\.md$)[^/]+)",
    patron: /^\/en\/blog\/(?!newsletter$)(?!boletin$)(?!.*\.md$)[^/]+$/,
    ttl: TTL_DINAMICA,
  },
  {
    source: "/criptico/:numero([1-9]\\d*)",
    patron: /^\/criptico\/[1-9]\d*$/,
    ttl: TTL_DINAMICA,
  },
  {
    source: "/en/criptico/:numero([1-9]\\d*)",
    patron: /^\/en\/criptico\/[1-9]\d*$/,
    ttl: TTL_DINAMICA,
  },
];

function normalizar(ruta: string): string {
  const sinBarra = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  return sinBarra.toLowerCase();
}

export function valorCabeceraCdn(ttl: number): string {
  // El SWR nunca supera al propio TTL para no servir respuestas obsoletas más tiempo del previsto.
  return `public, s-maxage=${ttl}, stale-while-revalidate=${ttl}`;
}

export function ttlCachePublica(ruta: string): number | null {
  const limpia = normalizar(ruta);
  const exacta = EXACTAS.get(limpia);
  if (exacta !== undefined) return exacta;
  for (const regla of DINAMICAS) {
    if (regla.patron.test(limpia)) return regla.ttl;
  }
  if (esCascaraApp(limpia)) return TTL_CASCARA;
  return null;
}

export function cabeceraCdnCache(ruta: string): string | null {
  const ttl = ttlCachePublica(ruta);
  return ttl === null ? null : valorCabeceraCdn(ttl);
}

export function esPaginaPublicaCacheable(ruta: string): boolean {
  return ttlCachePublica(ruta) !== null;
}

export function reglasCachePublica(): ReglaCacheConfig[] {
  const reglas: ReglaCacheConfig[] = [];
  // Evita que la CDN guarde payloads RSC 200 con digest de error al navegar en cliente.
  const sinRsc: { type: "header"; key: string }[] = [{ type: "header", key: "rsc" }];
  const cabeceras = (ttl: number) => [
    { key: "Vercel-CDN-Cache-Control", value: valorCabeceraCdn(ttl) },
    { key: "Cache-Control", value: CACHE_CONTROL_PUBLICA },
  ];
  for (const [source, ttl] of EXACTAS) {
    reglas.push({ source, missing: sinRsc, headers: cabeceras(ttl) });
  }
  for (const regla of DINAMICAS) {
    reglas.push({ source: regla.source, missing: sinRsc, headers: cabeceras(regla.ttl) });
  }
  for (const source of CASCARAS_EXACTAS) {
    reglas.push({ source, missing: sinRsc, headers: cabeceras(TTL_CASCARA) });
    reglas.push({ source: `/en${source}`, missing: sinRsc, headers: cabeceras(TTL_CASCARA) });
  }
  reglas.push(
    { source: "/privadas/:id", missing: sinRsc, headers: cabeceras(TTL_CASCARA) },
    { source: "/en/privadas/:id", missing: sinRsc, headers: cabeceras(TTL_CASCARA) },
    { source: "/ficha/:id", missing: sinRsc, headers: cabeceras(TTL_CASCARA) },
    { source: "/en/ficha/:id", missing: sinRsc, headers: cabeceras(TTL_CASCARA) },
  );
  return reglas;
}
