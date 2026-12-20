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
  IndicePantallas as IndicePantallasDatos,
  PantallaMeta,
} from "./datos";
import IndicePantallas, { generateMetadata as metaIndice } from "./page";
import { IconoPantalla } from "./_ui/Icono";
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
vi.mock("./datos", () => ({
  leerIndicePantallas: vi.fn(async () => mocks.indice),
  leerDetallePantalla: vi.fn(async () => mocks.detalle),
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

const FILA = {
  ticker: "AAA", nombre: "Alfa Inc.", sector: "Technology", nota: 70, nota_previa: 60,
  delta: 10, nueva: true, per: 12.5, per_percentil: 10,
  metricas: { per: 12.5 },
};

function detalleConSnapshot(p: PantallaCatalogo): DetallePantallaDatos {
  return {
    pantalla: meta(p),
    snapshot: {
      scan_fecha: "2026-11-30", scan_at: "2026-11-30T23:00:00Z",
      resumen: {
        total_puntuadas: 100, total_pasan: 25, per_mediana: 14,
        per_mercado_mediana: 16.3, per_vs_mercado_pct: -14.1,
        total_entradas: 1, total_salidas: 2, con_anterior: true,
        comparadas: null, subieron: null, bajaron: null, cambio_mediano: null,
        mayor_movimiento: null, posiciones_filas: null, posiciones_empresas: null,
        posiciones_inscripciones: null,
      },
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
      ...meta(p), tiene_snapshot: p.disponible, scan_fecha: p.disponible ? "2026-11-30" : null,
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
        "x-default": "https://vennett.app/screener",
      });
    }
    expect(es.alternates?.canonical).toBe("https://vennett.app/screener");
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/screener");
    expect(es.title).toBe(pantEs.pantallas_indice_meta_titulo);
    expect(en.title).toBe(pantEn.pantallas_indice_meta_titulo);
  });

  it("detalle en es y en con canonical propio y pareja exacta", async () => {
    idioma.valor = "es";
    const es = await metaDetalle({ params: Promise.resolve({ slug: pPerBajo.slug }) });
    idioma.valor = "en";
    const en = await metaDetalle({ params: Promise.resolve({ slug: pPerBajo.slug }) });
    expect(es.alternates?.languages).toEqual({
      es: "https://vennett.app/screener/acciones-per-bajo-eeuu",
      en: "https://vennett.app/en/screener/low-pe-us-stocks",
      "x-default": "https://vennett.app/screener/acciones-per-bajo-eeuu",
    });
    expect(es.alternates?.canonical).toBe("https://vennett.app/screener/acciones-per-bajo-eeuu");
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/screener/low-pe-us-stocks");
  });
});

describe("render de servidor", () => {
  it("índice lista las pantallas con tarjetas y JSON-LD, sin banda de cifras", async () => {
    mocks.indice = {
      ...mocks.indice!,
      pantallas: mocks.indice!.pantallas.map((p) => p.clave === pPerBajo.slug ? { ...p, tiene_snapshot: false } : p),
    };
    const html = renderToStaticMarkup(await IndicePantallas());
    expect(html).toContain(`<h1>${pantEs.pantallas_indice_titulo}</h1>`);
    expect(html).toContain("noviembre de 2026");
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('href="/screener/acciones-per-bajo-eeuu"');
    expect(html).toContain("<h3>Semiconductores baratos frente a su sector</h3>");
    expect(html).not.toContain(pantEs.pantallas_pendiente);
    expect(html).toContain('href="/screener/mejores-sp500"');
    expect(html).toContain(pantEs.pantallas_aviso_legal);
    expect(html).not.toContain("calc-tile");
    expect(html.match(/class="tile"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(html.match(/class="pant-tarjeta-cab"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(html).not.toContain(pantEs.pantallas_sin_snapshot_corto);
    expect(html).not.toContain(pantEs.pantallas_como_titulo);
    expect(html).not.toContain(pantEs.pantallas_como_nota);
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
  });

  it("cada pantalla tiene un icono propio y distinto", () => {
    const iconos = PANTALLAS.map((p) => renderToStaticMarkup(<IconoPantalla id={p.id} />));
    expect(new Set(iconos).size).toBe(PANTALLAS.length);
    expect(iconos.every((h) => h.includes('class="tile"'))).toBe(true);
  });

  it("índice sin conexión avisa y no inventa cifras", async () => {
    mocks.indice = null;
    const html = renderToStaticMarkup(await IndicePantallas());
    expect(html).toContain(pantEs.pantallas_indice_sin_conexion);
    expect(html).not.toContain('class="banda"');
  });

  it("detalle pinta resumen, filas, altas/bajas, reglas y relacionadas en es", async () => {
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).toContain("Acciones de EE. UU. con PER bajo (incluidas financieras), escaneo de noviembre de 2026");
    expect(html).toContain("Empresas que pasaron · De las 100 puntuadas");
    expect(html).not.toContain("pasaron esta pantalla");
    expect(html).toContain("14,0x");
    expect(html).toContain("PER mediano · Mediana del mercado: 16,3x");
    expect(html).toContain('class="banda"');
    expect(html).toContain('class="banda-grid" data-celdas="3"');
    expect(html).toContain('<b class="cifra">25</b>');
    expect(html).toContain(pantEs.pantalla_resumen_mov_label);
    expect(html).toContain("1 dentro · 2 fuera");
    expect(html).not.toContain("filas-dato");
    expect(html).toContain('class="filas-casa"');
    expect(html.match(/class="fila-casa"/g) ?? []).toHaveLength(1);
    expect(html).toContain('aria-hidden="true">AA</span>');
    expect(html).toContain("<b>AAA Alfa Inc.</b>");
    expect(html).toContain("Tecnología · Nueva este mes · +10,0");
    expect(html).toContain("PER 12,5x");
    expect(html).toContain("Nota 70,0 · +10,0");
    expect(html.match(/class="tile"/g) ?? []).toHaveLength(4);
    expect(html).toContain(pantEs.pantalla_nota_tabla);
    expect(html).toContain(pantEs.pantalla_nueva);
    expect(html).toContain(pantEs.pantalla_entraron);
    expect(html).toContain(pantEs.pantalla_salieron);
    expect(html).toContain(pantEs.pantalla_reglas_titulo);
    expect(html).toContain(`Regla ES ${pPerBajo.slug}`);
    expect(html).toContain(pantEs.pantalla_regla_acceso);
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('href="/screener/alta-rentabilidad-baja-deuda"');
    expect(html).toContain(pantEs.pantalla_cta_estrategia);
    expect(html).toContain(pantEs.pantalla_todas);
    expect(html).toContain(pantEs.pantalla_pie_aviso);
    expect(html).not.toContain("calc-tile");
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
  });

  it("detalle pinta una fila-casa por empresa en el orden del servidor", async () => {
    const detalle = detalleConSnapshot(pPerBajo);
    const segunda = { ...FILA, ticker: "BBB", nombre: "Beta SA", nota: 65, delta: null, nueva: false, per: 9 };
    mocks.detalle = {
      ...detalle,
      snapshot: { ...detalle.snapshot!, filas: [FILA, segunda] },
    };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html.match(/class="fila-casa"/g) ?? []).toHaveLength(2);
    expect(html).toContain('aria-hidden="true">BB</span>');
    expect(html).toContain("<b>BBB Beta SA</b>");
    expect(html).toContain("Tecnología · Se mantiene");
    expect(html).toContain("PER 9,0x");
    expect(html).toContain("Nota 65,0");
    expect(html.indexOf("AAA Alfa Inc.")).toBeLessThan(html.indexOf("BBB Beta SA"));
    expect(html.match(/class="pant-tarjeta-cab"/g) ?? []).toHaveLength(3);
  });

  it("banda de resumen usa las posiciones de más usadas y omite celdas vacías", async () => {
    const pMas = pantallaPorSlugEs("mas-usadas-estrategias-vennett")!;
    const detalle = detalleConSnapshot(pMas);
    mocks.detalle = {
      ...detalle,
      snapshot: {
        ...detalle.snapshot!,
        resumen: {
          ...detalle.snapshot!.resumen,
          per_mediana: null,
          per_mercado_mediana: null,
          con_anterior: false,
          posiciones_filas: 15,
          posiciones_empresas: 9,
          posiciones_inscripciones: 3,
        },
      },
    };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pMas.slug }) }));
    expect(html).toContain('class="banda-grid" data-celdas="2"');
    expect(html).toContain("La liga tiene 15 filas de posiciones de 9 empresas en 3 inscripciones.");
    expect(html).not.toContain(pantEs.pantalla_resumen_mov_label);
    expect(html).not.toContain("PER mediano");
  });

  it("índice y detalle mantienen jerarquía h1, h2 y h3 sin saltos", async () => {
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
        expect(niveles).toContain(3);
        expect(niveles.indexOf(2)).toBeLessThan(niveles.indexOf(3));
        for (let i = 1; i < niveles.length; i += 1) {
          expect(niveles[i]).toBeLessThanOrEqual(niveles[i - 1] + 1);
        }
      }
    }
  });

  it("índice y detalle no pintan migas visibles y empiezan por h1", async () => {
    for (const loc of ["es", "en"] as const) {
      idioma.valor = loc;
      const paginas = [
        renderToStaticMarkup(await IndicePantallas()),
        renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) })),
      ];
      for (const html of paginas) {
        expect(html).not.toContain("calc-migas");
        expect(html).not.toContain("<nav");
        expect(html).not.toContain(catalogos[loc].pantallas_migas_aria);
        expect(html).not.toContain(catalogos[loc].pantallas_migas_inicio);
        expect(html.match(/<h([1-6])[\s>]/)?.[1]).toBe("1");
      }
    }
  });

  it("detalle en inglés usa el texto inglés del registro y del catálogo", async () => {
    idioma.valor = "en";
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).toContain("November 2026 scan");
    expect(html).toContain(`Rule EN ${pPerBajo.slug}`);
    expect(html).toContain("New this month");
    expect(html).toContain("Companies passing · Out of 100 scored");
    expect(html).toContain("P/E 12.5x");
    expect(html).toContain("Score 70.0 · +10.0");
    expect(html).toContain("Technology · New this month · +10.0");
    expect(html.match(/class="pant-tarjeta-cab"/g) ?? []).toHaveLength(3);
    expect(html).not.toMatch(/pantalla_[a-z_]+/);
    const indice = renderToStaticMarkup(await IndicePantallas());
    expect(indice).toContain("<h1>Stock screener</h1>");
    expect(indice.match(/class="tile"/g) ?? []).toHaveLength(PANTALLAS.length);
    expect(indice).toContain(pantEn.pantallas_aviso_legal);
  });

  it("detalle disponible sin snapshot muestra solo las reglas, sin etiqueta de vacío", async () => {
    mocks.detalle = { pantalla: meta(pPerBajo), snapshot: null };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pPerBajo.slug }) }));
    expect(html).not.toContain("Todavía no hay snapshot publicado");
    expect(html).not.toContain("filas-casa");
    expect(html).not.toContain("banda-grid");
    expect(html).toContain("Regla ES acciones-per-bajo-eeuu");
  });

  it("detalle del S&P 500 sin snapshot muestra el estado vacío, sin motivo de no disponible", async () => {
    mocks.detalle = { pantalla: meta(pTop), snapshot: null };
    const html = renderToStaticMarkup(await DetallePantalla({ params: Promise.resolve({ slug: pTop.slug }) }));
    expect(html).not.toContain(pantEs.pantalla_no_disponible_titulo);
    expect(html).not.toContain("Motivo ES");
    expect(html).not.toContain("Todavía no hay snapshot publicado");
    expect(html).not.toContain("filas-casa");
    expect(html).not.toContain("banda-grid");
    expect(html).toContain("Regla ES mejores-sp500");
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
    expect(xml).toContain('hreflang="x-default" href="https://vennett.app/screener/acciones-per-bajo-eeuu"');
    expect(xml).toContain("top-rated-sp500-stocks");
    expect((xml.match(/<url>/g) ?? [])).toHaveLength(2 + 18 * 2);
  });
});
