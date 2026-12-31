import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "use-intl/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import pantEs from "@vennett/textos/messages/es/pantallas.json";
import pantEn from "@vennett/textos/messages/en/pantallas.json";
import { quitarIdioma, rutaEnIngles } from "@/i18n/rutas";
import { conMarcoPublico, GRUPOS_PIE } from "../_ui/enlacesPublicos";
import { PANTALLAS, pantallaPorSlugEs, type PantallaCatalogo } from "./catalogo";
import type {
  DetallePantalla as DetallePantallaDatos,
  FilaPantalla,
  IndicePantallas as IndicePantallasDatos,
  PantallaMeta,
  ResumenPantalla,
} from "./datos";
import IndicePantallas, { generateMetadata as metaIndice } from "./page";
import DetallePantalla, { generateMetadata as metaDetalle } from "./[slug]/page";
import { GET as getSitemapScreens } from "../../sitemap-screens.xml/route";

const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const catalogos = { es: pantEs as Record<string, string>, en: pantEn as Record<string, string> };
const mocks = vi.hoisted(() => ({
  indice: null as IndicePantallasDatos | null,
  detalle: null as DetallePantallaDatos | null,
}));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));
vi.mock("@/components/Enlace", () => ({
  default: (p: { href: string; className?: string; children?: unknown }) =>
    <a href={p.href} className={p.className}>{p.children as never}</a>,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));
vi.mock("next-intl", () => ({
  useTranslations: () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  useLocale: () => idioma.valor,
}));
vi.mock("./datos", () => ({
  leerIndicePantallas: vi.fn(async () => mocks.indice),
  leerDetallePantalla: vi.fn(async () => mocks.detalle),
}));
vi.mock("@/lib/blog/publico", async (original) => ({
  ...(await original<typeof import("@/lib/blog/publico")>()),
  articulosPorSlug: async (slugs: string[]) => slugs.map((slug) => ({ slug, titulo: `Título ${slug}`, resumen: "Resumen" })),
}));

function meta(p: PantallaCatalogo): PantallaMeta {
  return {
    clave: p.slug, slug_es: p.slug, slug_en: p.slugEn, familia: p.familia,
    titulo_es: "", titulo_en: "",
    regla_es: `Regla ES ${p.slug}`, regla_en: `Rule EN ${p.slug}`,
    orden_es: "Orden ES", orden_en: "Sort EN",
    disponible: p.disponible,
    motivo_es: p.disponible ? null : "Motivo ES",
    motivo_en: p.disponible ? null : "Reason EN",
    relacionadas: [...p.relacionadas],
  };
}

const pPerBajo = pantallaPorSlugEs("acciones-per-bajo-eeuu")!;
const pTop = pantallaPorSlugEs("mejores-sp500")!;
const pSalud = pantallaPorSlugEs("salud-infravalorada")!;
const pMas = pantallaPorSlugEs("mas-usadas-estrategias-vennett")!;

const METRICAS: FilaPantalla["metricas"] = {
  beneficio_neto: "43434000000",
  capitalizacion_usd: "2000000000",
  caja_total: "3000000000",
  deuda_total: "1000000000",
  roe_pct: 27.4,
  deuda_pn: 0.33,
  margen_neto_pct: 15.4,
  crecimiento_ventas_pct: 21.1,
  nota_valuacion: 7.2,
  nota_financiacion: 8.9,
  nota_fundamentales: 7.7,
  nota_catalizador: 6.1,
  veces: 2,
  estrategias: 2,
};

const FILA: FilaPantalla = {
  ticker: "AAA", nombre: "Alfa Inc.", sector: "Technology", nota: 70, nota_previa: 60,
  delta: 10, nueva: true, per: 12.5, per_percentil: 10,
  metricas: { ...METRICAS },
};
const FILA2: FilaPantalla = { ...FILA, ticker: "BBB", nombre: "Beta SA", nota: 65, delta: null, nueva: false, per: 9 };

function resumenBase(parcial: Partial<ResumenPantalla> = {}): ResumenPantalla {
  return {
    total_puntuadas: 100, total_pasan: 25, per_mediana: 14,
    per_mercado_mediana: 16.3, per_grupo_mediana: 21.5, per_vs_mercado_pct: -14.1,
    total_entradas: 1, total_salidas: 2, con_anterior: true,
    comparadas: null, subieron: null, bajaron: null, cambio_mediano: null,
    mayor_movimiento: null, posiciones_filas: null, posiciones_empresas: null,
    posiciones_inscripciones: null,
    ...parcial,
  };
}

function detalleConSnapshot(p: PantallaCatalogo): DetallePantallaDatos {
  return {
    pantalla: meta(p),
    snapshot: {
      scan_fecha: "2026-11-30", scan_at: "2026-11-30T23:00:00Z",
      resumen: resumenBase(),
      filas: [FILA],
      entradas: [FILA],
      salidas: [{ ...FILA, nota_previa: null, delta: null, nueva: null }],
    },
  };
}

beforeEach(() => {
  idioma.valor = "es";
  mocks.indice = {
    ultimo_escaneo: "2026-11-30",
    pantallas: PANTALLAS.map((p) => ({
      ...meta(p),
      tiene_snapshot: p.disponible,
      scan_fecha: p.disponible ? "2026-11-30" : null,
      resumen: resumenBase(),
      primera_fila: FILA,
      segunda_fila: FILA2,
    })),
  };
  mocks.detalle = detalleConSnapshot(pPerBajo);
});

describe("catálogo y rutas de pantallas", () => {
  it("tiene las 18 pantallas de la maqueta con slugs únicos y pareja es/en", () => {
    expect(PANTALLAS).toHaveLength(18);
    expect(new Set(PANTALLAS.map((p) => p.slug)).size).toBe(18);
    expect(new Set(PANTALLAS.map((p) => p.slugEn)).size).toBe(18);
    for (const p of PANTALLAS) {
      expect(rutaEnIngles(`/screener/${p.slug}`)).toBe(`/en/screener/${p.slugEn}`);
      expect(quitarIdioma(`/en/screener/${p.slugEn}`)).toBe(`/screener/${p.slug}`);
      for (const rel of p.relacionadas) {
        expect(PANTALLAS.some((x) => x.slug === rel && x.slug !== p.slug)).toBe(true);
      }
    }
    expect(PANTALLAS.filter((p) => !p.disponible)).toEqual([]);
  });

  it("usa el marco público y añade Pantallas al pie", () => {
    expect(conMarcoPublico("/screener")).toBe(true);
    expect(conMarcoPublico("/screener/acciones-per-bajo-eeuu")).toBe(true);
    expect(conMarcoPublico("/en/screener/low-pe-us-stocks")).toBe(true);
    const grupo = GRUPOS_PIE.find((g) => g.clave === "publico_pie_grupo_vennett");
    expect(grupo?.enlaces.map((e) => e.ruta)).toContain("/screener");
  });
});

describe("metadatos canónicos y hreflang", () => {
  it("índice en es y en con canonical y alternates recíprocos", async () => {
    idioma.valor = "es";
    const es = await metaIndice();
    idioma.valor = "en";
    const en = await metaIndice();
    for (const meta of [es, en]) {
      expect(meta.alternates?.languages).toEqual({
        es: "https://vennett.app/screener", en: "https://vennett.app/en/screener",
        "x-default": "https://vennett.app/en/screener",
      });
    }
    expect(es.alternates?.canonical).toBe("https://vennett.app/screener");
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/screener");
    expect(es.title).toBe(pantEs.pantallas_indice_meta_titulo.replace("{mes}", ""));
    expect(en.title).toBe(pantEn.pantallas_indice_meta_titulo.replace("{mes}", ", November 2026"));
    expect(String(es.title).length).toBeLessThanOrEqual(60);
    expect(String(en.title).length).toBeLessThanOrEqual(60);
    expect(String(es.description).length).toBeGreaterThanOrEqual(120);
    expect(String(es.description).length).toBeLessThanOrEqual(155);
    expect(String(en.description).length).toBeGreaterThanOrEqual(120);
    expect(String(en.description).length).toBeLessThanOrEqual(155);
  });

  it("cada detalle trae título SEO con marca y sustantivo y descripción de 120 a 155", async () => {
    for (const loc of ["es", "en"] as const) {
      idioma.valor = loc;
      for (const p of PANTALLAS) {
        mocks.detalle = detalleConSnapshot(p);
        const meta = await metaDetalle({ params: Promise.resolve({ slug: p.slug }) });
        const titulo = String(meta.title);
        const descripcion = String(meta.description);
        expect(titulo.length, `${loc} ${p.id} título`).toBeLessThanOrEqual(60);
        expect(titulo).toContain("Vennett");
        expect(titulo.toLowerCase()).toContain(loc === "es" ? "acciones" : "stocks");
        expect(descripcion.length, `${loc} ${p.id} descripción`).toBeGreaterThanOrEqual(120);
        expect(descripcion.length, `${loc} ${p.id} descripción`).toBeLessThanOrEqual(155);
        expect(descripcion).not.toContain("{fecha}");
        expect(descripcion).not.toContain("{mes}");
        expect(titulo).not.toContain("{mes}");
      }
    }
    idioma.valor = "es";
  });

  it("detalle en es y en con canonical propio y pareja exacta", async () => {
    idioma.valor = "es";
    const es = await metaDetalle({ params: Promise.resolve({ slug: pPerBajo.slug }) });
    idioma.valor = "en";
    const en = await metaDetalle({ params: Promise.resolve({ slug: pPerBajo.slug }) });
    expect(es.alternates?.languages).toEqual({
      es: "https://vennett.app/screener/acciones-per-bajo-eeuu",
      en: "https://vennett.app/en/screener/low-pe-us-stocks",
      "x-default": "https://vennett.app/en/screener/low-pe-us-stocks",
    });
    expect(es.alternates?.canonical).toBe("https://vennett.app/screener/acciones-per-bajo-eeuu");
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/screener/low-pe-us-stocks");
  });
});

describe("render de servidor", () => {
  it("índice lista las 18 con directorio, filtros, guía y JSON-LD, sin iconos", async () => {
    const html = renderToStaticMarkup(await IndicePantallas());
    expect(html).toContain('<h1 class="sg-h1">Screener de acciones</h1>');
    expect(html).toContain("<b>18</b>");
    expect(html).toContain("más de 5.500 empresas");
    expect(html).toContain("Dejan fuera los fondos y las sociedades pantalla");
    expect(html).not.toContain("<b>100</b>");
    expect(html).toContain("noviembre de 2026");
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('href="/screener/acciones-per-bajo-eeuu"');
    expect(html.match(/class="sg-dir-row"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(html.match(/class="sg-dir-tit"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(html).not.toContain(pantEs.pantallas_pendiente);
    expect(html).not.toContain('class="tile"');
    expect(html).toContain("Todas<small>(18)</small>");
    expect(html).toContain("25 emp.");
    expect(html).toContain("PER 12,5x (nota 70,0)");
    expect(html).toContain("pasan med. 14,0x");
    expect(html).toContain(pantEs.pantallas_como_titulo);
    expect(html).toContain(pantEs.pantalla_como_per_titulo);
    expect(html).toContain(pantEs.pantallas_aviso_legal);
    expect(html).toContain(pantEs.pantalla_cta_estrategia);
    const titulos = [...html.matchAll(/sg-dir-tit">([^<]+)</g)].map((m) => m[1]);
    const pos = (texto: string) => titulos.findIndex((x) => x.includes(texto));
    expect(pos("Medianas de calidad")).toBeGreaterThanOrEqual(0);
    expect(pos("Medianas de calidad")).toBeLessThan(pos("Alta rentabilidad"));
    expect(pos("con PER bajo")).toBeGreaterThan(pos("Mucha caja"));
    expect(html).not.toContain(" · ");
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
  });

  it("índice con lista vacía avisa, mantiene las listas y no inventa cifras", async () => {
    mocks.indice = { ultimo_escaneo: null, pantallas: [] };
    const html = renderToStaticMarkup(await IndicePantallas());
    expect(html).toContain(pantEs.pantallas_indice_lead_sin_datos);
    expect(html.match(/class="sg-dir-row"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(html).not.toContain("sg-kpis");
  });

  it("detalle devuelve 404 cuando el backend no tiene la pantalla (null)", async () => {
    mocks.detalle = null;
    await expect(DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("detalle de PER bajo pinta respuesta, KPIs, tabla desplegable, cambios y reglas", async () => {
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).toContain('<h1 class="sg-h1">Acciones de EE. UU. con PER bajo (incluidas financieras)</h1>');
    expect(html).toContain("Ninguna declara pérdidas.");
    expect(html).toContain("todas por debajo de 12,5x");
    expect(html).toContain("Foto del 30 de noviembre de 2026.");
    expect(html).toContain('class="sg-kpis"');
    expect(html).toContain(pantEs.pantalla_kpi_pasan_per);
    expect(html).toContain("PER med. mercado");
    expect(html).toContain("16,3x");
    expect(html).toContain(pantEs.pantalla_caution_per_bajo);
    expect(html).toContain(pantEs.pantalla_solo_beneficio);
    expect(html.match(/class="sg-row"/g) ?? []).toHaveLength(1);
    expect(html).toContain('<span class="sg-co-nom">Alfa Inc.</span>');
    expect(html).toContain('<span class="sg-tk">AAA</span>');
    expect(html).toContain("12,50x");
    expect(html).toContain(pantEs.pantalla_pilar_valoracion);
    expect(html).toContain("7,2 / 9");
    expect(html).toContain(pantEs.pantalla_hecho_cap);
    expect(html).toContain("2,0 MM$");
    expect(html).toContain(pantEs.pantalla_pie_nota_tabla);
    expect(html).toContain(pantEs.pantalla_mov_titulo);
    expect(html).toContain("Entran 1");
    expect(html).toContain("(1 entra, 2 salen)");
    expect(html).toContain(pantEs.pantalla_reglas_titulo);
    expect(html).toContain(`Regla ES ${pPerBajo.slug}`);
    expect(html).toContain(pantEs.pantalla_regla_acceso);
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('"@type":"Dataset"');
    expect(html).toContain('"dateModified":"2026-11-30T23:00:00Z"');
    expect(html).toContain('"temporalCoverage":"2026-11-30"');
    expect(html.match(/class="sg-dir-row"/g) ?? []).toHaveLength(3);
    expect(html).toContain('href="/screener/alta-rentabilidad-baja-deuda"');
    expect(html).toContain(pantEs.pantalla_cta_estrategia);
    expect(html).toContain(pantEs.pantalla_pie_aviso);
    expect(html).not.toContain(" · ");
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
  });

  it("PER bajo marca las pérdidas y ordena las filas del servidor", async () => {
    const detalle = detalleConSnapshot(pPerBajo);
    const pierde: FilaPantalla = {
      ...FILA2,
      metricas: { ...METRICAS, beneficio_neto: "-43700000" },
    };
    mocks.detalle = {
      ...detalle,
      snapshot: { ...detalle.snapshot!, filas: [FILA, pierde] },
    };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html.match(/class="sg-row"/g) ?? []).toHaveLength(2);
    expect(html.indexOf("Alfa Inc.")).toBeLessThan(html.indexOf("Beta SA"));
    expect(html).toContain(pantEs.pantalla_declara_perdidas);
    expect(html).toContain('class="sg-val-pri sg-neg"');
    expect(html).toContain("<b>1</b> declaran pérdidas.");
  });

  it("sector enseña la mediana exacta del grupo y el descuento de cada fila", async () => {
    mocks.detalle = detalleConSnapshot(pSalud);
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pSalud.slug }) }));
    expect(html).toContain("mediana del grupo");
    expect(html).toContain("21,5x");
    expect(html).toContain(pantEs.pantalla_kpi_med_grupo);
    expect(html).toContain("42 % por debajo");
    expect(html).toContain(pantEs.pantalla_tag_nueva);
    expect(html).toContain(pantEs.pantalla_regla_fuente_sector.trim());
  });

  it("enlaza los artículos de su tema, y sin ninguno no pinta la sección", async () => {
    mocks.detalle = detalleConSnapshot(pTop);
    const con = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pTop.slug }) }));
    expect(con).toContain('href="/blog/activos-vs-sp500"');
    mocks.detalle = detalleConSnapshot(pSalud);
    const sin = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pSalud.slug }) }));
    expect(sin).not.toContain(pantEs.pantalla_articulos_titulo);
  });

  it("más usadas enseña el empate del corte y su aviso, sin cambios del mes", async () => {
    const detalle = detalleConSnapshot(pMas);
    mocks.detalle = {
      ...detalle,
      snapshot: {
        ...detalle.snapshot!,
        resumen: resumenBase({ posiciones_inscripciones: 3, con_anterior: false }),
        filas: [FILA, FILA2],
      },
    };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pMas.slug }) }));
    expect(html).toContain(pantEs.pantalla_caution_mas_usadas);
    expect(html).toContain("Empate a 2 estrategias: se muestran 2 de 25 empresas");
    expect(html).toContain(pantEs.pantalla_kpi_estrategias_activas);
    expect(html).not.toContain(pantEs.pantalla_mov_titulo);
  });

  it("subidas, bajadas y más usadas no enseñan el panel de cambios", async () => {
    for (const slugEs of ["mayores-subidas-nota-mes", "mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett"]) {
      const p = pantallaPorSlugEs(slugEs)!;
      mocks.detalle = detalleConSnapshot(p);
      const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: p.slug }) }));
      expect(html).not.toContain(pantEs.pantalla_mov_titulo);
      expect(html).not.toContain(pantEs.pantalla_mov_entraron_n.replace("{n}", "1"));
    }
  });

  it("un nombre numérico o igual al ticker no se pinta duplicado", async () => {
    const detalle = detalleConSnapshot(pPerBajo);
    mocks.detalle = {
      ...detalle,
      snapshot: {
        ...detalle.snapshot!,
        filas: [
          { ...FILA, nombre: "27762" },
          { ...FILA, ticker: "BBB", nombre: "BBB" },
          { ...FILA, ticker: "CCC", nombre: null },
        ],
      },
    };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).not.toContain("27762");
    expect(html).toContain('<span class="sg-co-nom">AAA</span>');
    expect(html).toContain('<span class="sg-co-nom">BBB</span>');
    expect(html).toContain('<span class="sg-co-nom">CCC</span>');
  });

  it("detalle disponible sin snapshot muestra solo las reglas, sin tabla", async () => {
    mocks.detalle = { pantalla: meta(pPerBajo), snapshot: null };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).not.toContain("sg-row");
    expect(html).not.toContain("sg-kpis");
    expect(html).toContain("Regla ES acciones-per-bajo-eeuu");
  });

  it("detalle del S&P 500 sin snapshot no enseña motivo de no disponible", async () => {
    mocks.detalle = { pantalla: meta(pTop), snapshot: null };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pTop.slug }) }));
    expect(html).not.toContain(pantEs.pantalla_no_disponible_titulo);
    expect(html).not.toContain("Motivo ES");
    expect(html).not.toContain("sg-row");
    expect(html).toContain("Regla ES mejores-sp500");
  });

  it("detalle en inglés usa el texto inglés y sin puntos medios", async () => {
    idioma.valor = "en";
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).toContain('<h1 class="sg-h1">Low P/E US stocks (financials included)</h1>');
    expect(html).toContain("25 of 100 companies");
    expect(html).toContain("Rule EN acciones-per-bajo-eeuu");
    expect(html).toContain("passing (P/E 1 to 70)");
    expect(html).toContain("12.50x");
    expect(html).toContain("Technology");
    expect(html).not.toContain(" · ");
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
    const indice = renderToStaticMarkup(await IndicePantallas());
    expect(indice).toContain('<h1 class="sg-h1">Stock screener</h1>');
    expect(indice.match(/class="sg-dir-row"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(indice).toContain(pantEn.pantallas_aviso_legal);
  });

  it("índice y detalle mantienen jerarquía sin saltos y con migas visibles", async () => {
    for (const loc of ["es", "en"] as const) {
      idioma.valor = loc;
      const paginas = [
        renderToStaticMarkup(await IndicePantallas()),
        renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) })),
      ];
      for (const html of paginas) {
        const niveles = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
        expect(niveles[0]).toBe(1);
        expect(niveles).toContain(2);
        for (let i = 1; i < niveles.length; i += 1) {
          expect(niveles[i]).toBeLessThanOrEqual(niveles[i - 1] + 1);
        }
        expect(html).toContain("calc-migas");
        expect(html).toContain(catalogos[loc].pantallas_migas_inicio);
        expect(html.match(/<h([1-6])[\s>]/)?.[1]).toBe("1");
      }
    }
  });

  it("slug desconocido lanza notFound", async () => {
    await expect(DetallePantalla({ params: Promise.resolve({ slug: "no-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("sitemap-screens.xml", () => {
  it("lista índice y detalles disponibles en ambos idiomas con xhtml:link", async () => {
    const respuesta = await getSitemapScreens();
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("content-type")).toContain("application/xml");
    const xml = await respuesta.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain("<loc>https://vennett.app/screener</loc>");
    expect(xml).toContain("<loc>https://vennett.app/en/screener</loc>");
    expect(xml).toContain("<loc>https://vennett.app/screener/acciones-per-bajo-eeuu</loc>");
    expect(xml).toContain("<loc>https://vennett.app/en/screener/low-pe-us-stocks</loc>");
    expect(xml).toContain('hreflang="x-default" href="https://vennett.app/en/screener/low-pe-us-stocks"');
    expect(xml).toContain("<lastmod>2026-11-30</lastmod>");
    expect(xml).toContain("top-rated-sp500-stocks");
    expect((xml.match(/<url>/g) ?? [])).toHaveLength(2 + 18 * 2);
  });
});
