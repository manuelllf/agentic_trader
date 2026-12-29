import { z } from "zod";
import type { Locale } from "@/i18n/locale";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { PLAZO_MS } from "../backend";
import { idiomaSchema, redondear } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta, Resultado } from "../herramienta";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type MetaApi = {
  clave: string; slug_es: string; slug_en: string; familia: string;
  titulo_es: string; titulo_en: string; regla_es: string; regla_en: string;
  orden_es: string; orden_en: string; disponible: boolean; relacionadas: string[];
};
type ResumenApi = {
  total_puntuadas: number; total_pasan: number; per_mediana: number | null;
  total_entradas: number; total_salidas: number;
};
type FilaApi = {
  ticker: string; nombre: string | null; sector: string | null;
  nota: number; nota_previa: number | null; delta: number | null; nueva: boolean | null;
  per: number | null; per_percentil: number | null;
  metricas: Record<string, number | string>;
};
type IndiceApi = {
  ultimo_escaneo: string | null;
  pantallas: (MetaApi & { resumen: ResumenApi | null })[];
};
type DetalleApi = {
  pantalla: MetaApi;
  snapshot: {
    scan_fecha: string; scan_at: string; resumen: ResumenApi;
    filas: FilaApi[]; entradas: FilaApi[]; salidas: FilaApi[];
  } | null;
};

async function leerIndice(): Promise<IndiceApi | null> {
  try {
    const r = await fetch(`${API_URL}/liga/publico/pantallas`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(PLAZO_MS) });
    return r.ok ? ((await r.json()) as IndiceApi) : null;
  } catch {
    return null;
  }
}

async function leerDetalle(slugEs: string): Promise<DetalleApi | null> {
  try {
    const r = await fetch(`${API_URL}/liga/publico/pantallas/${encodeURIComponent(slugEs)}`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(PLAZO_MS) });
    return r.ok ? ((await r.json()) as DetalleApi) : null;
  } catch {
    return null;
  }
}

function sinPantallas(lang: Locale): Resultado {
  const message = lang === "en" ? "The public stock screen data is not available right now." : "Los datos públicos del screener no están disponibles ahora mismo.";
  return { datos: conAviso({ available: false, message }, lang, urlPublica("/screener", lang)), error: true };
}

function metricasPublicas(metricas: FilaApi["metricas"]): Record<string, number | string> {
  const salida: Record<string, number | string> = {};
  for (const [clave, valor] of Object.entries(metricas)) {
    const n = typeof valor === "number" ? valor : Number(valor);
    salida[clave] = Number.isFinite(n) && `${valor}`.trim() !== "" ? redondear(n, 4) : valor;
  }
  return salida;
}

function filaPublica(f: FilaApi) {
  return {
    ticker: f.ticker,
    name: f.nombre,
    sector: f.sector,
    score: redondear(f.nota, 2),
    previous_score: f.nota_previa !== null ? redondear(f.nota_previa, 2) : null,
    change: f.delta !== null ? redondear(f.delta, 2) : null,
    is_new: f.nueva,
    pe: f.per !== null ? redondear(f.per, 2) : null,
    pe_percentile: f.per_percentil !== null ? redondear(f.per_percentil, 2) : null,
    metrics: metricasPublicas(f.metricas),
  };
}

const esquemaLista = z.strictObject({ lang: idiomaSchema });

export const listaPantallas: DefinicionHerramienta<typeof esquemaLista> = {
  nombre: "list_stock_screens",
  titulo: "Stock screens (Vennett screener)",
  descripcion:
    "List the 18 public Vennett stock screens (sector P/E lists, combined rules and S&P 500 rankings) with their exact rule, sort order, localized slug and passing count from the latest monthly scan. Paper trading data only.",
  esquema: esquemaLista,
  async ejecutar({ lang }) {
    const datos = await leerIndice();
    if (!datos) return sinPantallas(lang);
    return {
      datos: conAviso(
        {
          screens: datos.pantallas.map((p) => ({
            slug: lang === "en" ? p.slug_en : p.slug_es,
            slug_es: p.slug_es,
            family: p.familia,
            title: lang === "en" ? p.titulo_en : p.titulo_es,
            rule: lang === "en" ? p.regla_en : p.regla_es,
            sort: lang === "en" ? p.orden_en : p.orden_es,
            available: p.disponible,
            passing: p.resumen?.total_pasan ?? null,
            url: urlPublica(`/screener/${p.slug_es}`, lang),
          })),
        },
        lang,
        urlPublica("/screener", lang),
        datos.ultimo_escaneo,
      ),
    };
  },
};

const esquemaDetalle = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]+$/).max(90).describe("Screen slug in Spanish or English (see list_stock_screens): lowercase letters, digits and hyphens only, max 90 characters."),
  limit: z.number().int().min(1).max(25).default(25).describe("Maximum number of rows to return. Integer from 1 to 25. Default: 25."),
  lang: idiomaSchema,
});

export const detallePantalla: DefinicionHerramienta<typeof esquemaDetalle> = {
  nombre: "get_stock_screen",
  titulo: "One stock screen",
  descripcion:
    "Get one Vennett stock screen by slug (Spanish or English): exact rule and sort order, scan date, summary counts and the first rows (ticker, company, sector, Vennett score, previous score, change, P/E and public metrics), plus entries and exits versus the previous scan. The available slugs are the ones returned by list_stock_screens.",
  esquema: esquemaDetalle,
  async ejecutar({ slug, limit, lang }) {
    const p = PANTALLAS.find((x) => x.slug === slug || x.slugEn === slug);
    if (!p) return { datos: conAviso({ found: false, slug }, lang, urlPublica("/screener", lang)), error: true };
    const datos = await leerDetalle(p.slug);
    if (!datos) return sinPantallas(lang);
    const snap = datos.snapshot;
    const url = urlPublica(`/screener/${p.slug}`, lang);
    const corta = (f: FilaApi) => ({ ticker: f.ticker, name: f.nombre, sector: f.sector });
    return {
      datos: conAviso(
        {
          found: true,
          slug: lang === "en" ? datos.pantalla.slug_en : datos.pantalla.slug_es,
          slug_es: datos.pantalla.slug_es,
          family: datos.pantalla.familia,
          title: lang === "en" ? datos.pantalla.titulo_en : datos.pantalla.titulo_es,
          rule: lang === "en" ? datos.pantalla.regla_en : datos.pantalla.regla_es,
          sort: lang === "en" ? datos.pantalla.orden_en : datos.pantalla.orden_es,
          available: datos.pantalla.disponible,
          scan_date: snap?.scan_fecha ?? null,
          summary: snap ? {
            total_scored: snap.resumen.total_puntuadas,
            total_passing: snap.resumen.total_pasan,
            median_pe: snap.resumen.per_mediana !== null ? redondear(snap.resumen.per_mediana, 2) : null,
            entries: snap.resumen.total_entradas,
            exits: snap.resumen.total_salidas,
          } : null,
          rows: (snap?.filas ?? []).slice(0, limit).map(filaPublica),
          entries: (snap?.entradas ?? []).slice(0, limit).map(corta),
          exits: (snap?.salidas ?? []).slice(0, limit).map(corta),
        },
        lang,
        url,
        snap?.scan_fecha ?? null,
      ),
    };
  },
};
