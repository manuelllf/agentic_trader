// @vitest-environment jsdom
import { Children, cloneElement, isValidElement, act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import calcEs from "@vennett/textos/messages/es/calculadoras.json";
import calcEn from "@vennett/textos/messages/en/calculadoras.json";
import activosEs from "@vennett/textos/messages/es/activos.json";
import activosEn from "@vennett/textos/messages/en/activos.json";
import builderEs from "@vennett/textos/messages/es/builder.json";
import builderEn from "@vennett/textos/messages/en/builder.json";
import type { PortadaDemo } from "@/lib/liga/portada";
import { ORDEN_ESTILOS } from "@/lib/liga/portada";
import { aporteNecesario, comisionesFondos, interesCompuesto, objetivoFire, rentabilidadAnualizada, tasaReal, valorPresente } from "@/lib/calculos";
import { CALCULADORAS, calculadoraPorSlug, calculadorasPublicadas, otrasCalculadoras } from "./catalogo";
import { BloqueVennett } from "./_ui/BloqueVennett";
import { crearFormateadores, validarCampo } from "./_ui/formato";
import { PREGUNTAS_POR_CALCULADORA } from "./_ui/FaqCalculadora";
import IndiceCalculadoras, { generateMetadata as metaIndice } from "./page";
import PaginaInteresCompuesto, { generateMetadata as metaInteres } from "./interes-compuesto/page";
import { CalculadoraInteres } from "./interes-compuesto/CalculadoraInteres";
import PaginaAhorroObjetivo, { generateMetadata as metaObjetivo } from "./ahorro-mensual-objetivo/page";
import { CalculadoraObjetivo } from "./ahorro-mensual-objetivo/CalculadoraObjetivo";
import PaginaFire, { generateMetadata as metaFire } from "./fire/page";
import { CalculadoraFire } from "./fire/CalculadoraFire";
import PaginaComisionesFondos, { generateMetadata as metaComisiones } from "./comisiones-fondos/page";
import { CalculadoraComisiones } from "./comisiones-fondos/CalculadoraComisiones";
import PaginaRentabilidadAnualizada, { generateMetadata as metaRentabilidad } from "./rentabilidad-anualizada/page";
import PaginaActivos from "./activos/page";
import { CalculadoraRentabilidad } from "./rentabilidad-anualizada/CalculadoraRentabilidad";
import { INICIO_INTERES, INICIO_OBJETIVO, INICIO_FIRE, INICIO_COMISIONES, INICIO_RENTABILIDAD } from "./inicios";

const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const disponibles = vi.hoisted(() => ({ valor: true }));
const portada = vi.hoisted(() => ({ valor: null as unknown }));
const ejemploActivosWeb = vi.hoisted(() => ({ valor: null as unknown }));
const catalogoActivosWeb = vi.hoisted(() => ({ valor: null as unknown }));
const catalogos = vi.hoisted(() => ({ es: {} as Record<string, string>, en: {} as Record<string, string> }));
Object.assign(catalogos.es, calcEs, builderEs, activosEs);
Object.assign(catalogos.en, calcEn, builderEn, activosEn);

vi.mock("@/lib/liga/activos", async (original) => ({
  ...(await original<typeof import("@/lib/liga/activos")>()),
  activosDisponibles: vi.fn(async () => disponibles.valor),
  leerEjemploActivos: async () => ejemploActivosWeb.valor,
  leerCatalogoActivos: async () => catalogoActivosWeb.valor,
}));
vi.mock("@/lib/liga/portada", async (original) => ({
  ...(await original<typeof import("@/lib/liga/portada")>()),
  leerPortadaDemo: async () => portada.valor,
}));
vi.mock("@/lib/blog/publico", async (original) => ({
  ...(await original<typeof import("@/lib/blog/publico")>()),
  articulosPorSlug: async (slugs: string[]) => slugs.map((slug) => ({ slug, titulo: `Título ${slug}`, resumen: "Resumen" })),
}));

vi.mock("@/components/Enlace", () => ({
  default: (p: { href: string; className?: string; children: ReactNode }) => (
    <a href={p.href} className={p.className}>
      {p.children}
    </a>
  ),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));

async function resolverServidor(nodo: ReactNode): Promise<ReactNode> {
  if (Array.isArray(nodo)) return Promise.all(nodo.map(resolverServidor));
  if (!isValidElement(nodo)) return nodo;
  const el = nodo as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === "function") {
    const fn = el.type as (props: Record<string, unknown>) => ReactNode | Promise<ReactNode>;
    const esAsync = fn.constructor.name === "AsyncFunction";
    if (esAsync) return resolverServidor(await fn(el.props));
    // Los componentes de servidor síncronos (MarcoCalculadora) pueden contener hijos async (Relacionadas).
    const nombre = fn.name;
    if (nombre === "MarcoCalculadora") return resolverServidor(await fn(el.props));
    return el;
  }
  if (el.props.children === undefined) return el;
  const hijos = await Promise.all(Children.toArray(el.props.children).map(resolverServidor));
  return cloneElement(el, undefined, ...hijos);
}

async function renderServidor(elemento: ReactNode, locale: "es" | "en" = "es"): Promise<string> {
  const resuelto = await resolverServidor(elemento);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={catalogos[locale]}>
      {resuelto}
    </NextIntlClientProvider>,
  );
}

function cambiarCampo(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("catálogo de calculadoras", () => {
  it("tiene seis calculadoras con slugs únicos y búsqueda por slug", () => {
    expect(CALCULADORAS).toHaveLength(6);
    expect(new Set(CALCULADORAS.map((c) => c.slug)).size).toBe(6);
    expect(calculadoraPorSlug("fire")?.clave).toBe("fire");
    expect(calculadoraPorSlug("no-existe")).toBeUndefined();
    expect(calculadorasPublicadas(true)).toHaveLength(6);
    expect(calculadorasPublicadas(false)).toHaveLength(5);
    expect(calculadorasPublicadas(false).map((c) => c.slug)).not.toContain("activos");
    expect(otrasCalculadoras("fire", true)).toHaveLength(5);
    expect(otrasCalculadoras("fire", false)).toHaveLength(4);
    expect(otrasCalculadoras("fire", false).map((c) => c.slug)).not.toContain("activos");
    expect(otrasCalculadoras("fire").map((c) => c.slug)).not.toContain("fire");
  });
});

const PASAN: Record<string, number> = {
  calidad: 412,
  dividendo: 350,
  crecimiento: 280,
  maduros: 190,
  balance: 120,
  castigadas: 80,
  pequenas: 45,
  defensivas: 40,
};

const NOMBRES = ["Alfa SA", "Beta SA", "Gamma SA", "Delta SA", "Epsilon SA"];

function demoPortada(): PortadaDemo {
  return {
    foto_id: 1,
    notas_del: "2026-11-30",
    total: 5692,
    anillos: [],
    semana: null,
    casa_acumulada: [],
    estilos: Object.fromEntries(
      ORDEN_ESTILOS.map((clave) => [
        clave,
        {
          pasan: PASAN[clave],
          mapa: "",
          reglas: [],
          cinco: [],
          elegidas: NOMBRES.map((nombre, i) => ({
            ticker: `T${i}`,
            nombre,
            rango: i,
            nota: 90 - i,
          })),
        },
      ]),
    ),
  };
}

describe("render de servidor (sin JavaScript)", () => {
  beforeEach(() => {
    disponibles.valor = true;
    portada.valor = null;
    ejemploActivosWeb.valor = null;
    catalogoActivosWeb.valor = null;
  });

  it("el índice lista las seis calculadoras con sus enlaces y JSON-LD", async () => {
    idioma.valor = "es";
    const html = await renderServidor(await IndiceCalculadoras(), "es");
    expect(html).toContain(`<h1>${calcEs.calc_indice_titulo}</h1>`);
    for (const c of CALCULADORAS) expect(html).toContain(`href="${c.ruta}"`);
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("el índice oculta activos en tarjetas y JSON-LD cuando no hay datos", async () => {
    disponibles.valor = false;
    idioma.valor = "es";
    const html = await renderServidor(await IndiceCalculadoras(), "es");
    expect(html).not.toContain("/calculadoras/activos");
    for (const c of calculadorasPublicadas(false)) expect(html).toContain(`href="${c.ruta}"`);
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("interés compuesto pinta el ejemplo resuelto, la fórmula, la tabla y JSON-LD", async () => {
    idioma.valor = "es";
    const html = await renderServidor(await PaginaInteresCompuesto(), "es");
    const fmt = crearFormateadores("es");
    const esperado = interesCompuesto({
      capital: INICIO_INTERES.capital,
      aporte: INICIO_INTERES.aporte,
      tasaAnual: INICIO_INTERES.tasa / 100,
      anios: INICIO_INTERES.anios,
    });
    expect(html).toContain(`<h1>${calcEs.calc_interes_h1}</h1>`);
    expect(html).toContain(fmt.eur.format(esperado.final));
    expect(html).toContain(calcEs.calc_como_titulo);
    expect(html).toContain("<sup>1/12</sup>");
    expect(html).toContain(calcEs.calc_interes_nota);
    expect(html).toContain('href="/calculadoras/fire"');
    expect(html).toContain('href="/calculadoras/activos"');
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).not.toMatch(/calc_[a-z_]+/);

    disponibles.valor = false;
    const htmlSinActivos = await renderServidor(await PaginaInteresCompuesto(), "es");
    expect(htmlSinActivos).not.toContain('href="/calculadoras/activos"');
    expect(htmlSinActivos).toContain('href="/calculadoras/fire"');
  });

  it("interés compuesto pinta preguntas, tarjeta a la guía y JSON-LD espejo en es y en", async () => {
    const final30 = interesCompuesto({ capital: 1000, tasaAnual: 0.05, anios: 30 }).final;
    expect(Math.round(final30)).toBe(4322);
    expect(Math.log(2) / Math.log(1.05)).toBeCloseTo(14.2, 1);

    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      const cat = lang === "es" ? calcEs : calcEn;
      const html = await renderServidor(await PaginaInteresCompuesto(), lang);
      const faq = [
        [cat.calc_interes_faq1_q, cat.calc_interes_faq1_d],
        [cat.calc_interes_faq2_q, cat.calc_interes_faq2_d],
        [cat.calc_interes_faq3_q, cat.calc_interes_faq3_d],
      ];
      expect(html).toContain(cat.calc_faq_titulo);
      for (const [q, d] of faq) {
        expect(html).toContain(q);
        expect(html).toContain(d);
      }
      const formateado = crearFormateadores(lang).eur.format(Math.round(final30));
      const sinSeparadores = (s: string) => s.replace(/[.,]/g, "").replace(/\s/g, " ");
      expect(sinSeparadores(faq[0][1])).toContain(sinSeparadores(formateado));
      expect(html).toContain('href="/aprender/que-es-el-interes-compuesto"');
      expect(html).toContain(cat.calc_interes_guia_t);
      expect(html).toContain(cat.calc_interes_guia_d);
      expect(html).toContain(cat.calc_interes_guia_enlace);

      const iFaq = html.indexOf('class="calc-faq"');
      const iGuia = html.indexOf('class="calc-guia"');
      const iNota = html.indexOf('class="calc-nota"');
      expect(iFaq).toBeGreaterThan(-1);
      expect(iGuia).toBeGreaterThan(iFaq);
      expect(iNota).toBeGreaterThan(iGuia);

      const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
        const parsed = JSON.parse(m[1]) as Record<string, unknown> | Record<string, unknown>[];
        return Array.isArray(parsed) ? parsed : [parsed];
      });
      const faqJson = scripts.find((s) => s["@type"] === "FAQPage") as
        | { mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }> }
        | undefined;
      expect(faqJson?.mainEntity).toEqual(
        faq.map(([q, d]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: d } })),
      );
      const webApp = scripts.find((s) => s["@type"] === "WebApplication") as { featureList?: string[] } | undefined;
      expect(webApp?.featureList).toEqual([
        cat.calc_interes_feature_1,
        cat.calc_interes_feature_2,
        cat.calc_interes_feature_3,
        cat.calc_interes_feature_4,
        cat.calc_interes_feature_5,
      ]);
      expect(html).not.toMatch(/calc_[a-z_]+/);
    }
  });

  it("ahorro mensual pinta el ejemplo resuelto en español e inglés", async () => {
    const aporte = Math.ceil(
      aporteNecesario({
        capital: INICIO_OBJETIVO.capital,
        tasaAnual: INICIO_OBJETIVO.tasa / 100,
        anios: INICIO_OBJETIVO.anios,
        objetivo: INICIO_OBJETIVO.objetivo,
      }),
    );

    idioma.valor = "es";
    const htmlEs = await renderServidor(await PaginaAhorroObjetivo(), "es");
    expect(htmlEs).toContain(`<h1>${calcEs.calc_objetivo_h1}</h1>`);
    expect(htmlEs).toContain(crearFormateadores("es").eur.format(aporte));
    expect(htmlEs).toContain('"@type":"WebApplication"');
    expect(htmlEs).not.toMatch(/calc_[a-z_]+/);

    idioma.valor = "en";
    const htmlEn = await renderServidor(await PaginaAhorroObjetivo(), "en");
    expect(htmlEn).toContain(`<h1>${calcEn.calc_objetivo_h1}</h1>`);
    expect(htmlEn).toContain(crearFormateadores("en").eur.format(aporte));
    expect(htmlEn).not.toMatch(/calc_[a-z_]+/);
  });

  it("FIRE pinta el capital objetivo calculado, el tiempo estimado y JSON-LD", async () => {
    idioma.valor = "es";
    const html = await renderServidor(await PaginaFire(), "es");
    const objetivo = objetivoFire({ gastoMensual: INICIO_FIRE.gasto, retirada: INICIO_FIRE.retirada / 100 });
    expect(html).toContain(`<h1>${calcEs.calc_fire_h1}</h1>`);
    expect(html).toContain(crearFormateadores("es").eur.format(objetivo));
    expect(html).toContain(calcEs.calc_fire_nota);
    expect(html).toContain('href="/blog/regla-4-fire"');
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("comisiones de fondos pinta la diferencia de 65.552 €, la fórmula y JSON-LD en es y en", async () => {
    const esperado = comisionesFondos({
      capital: INICIO_COMISIONES.capital,
      aporte: INICIO_COMISIONES.aporte,
      tasaAnual: INICIO_COMISIONES.tasa / 100,
      anios: INICIO_COMISIONES.anios,
      comisionA: INICIO_COMISIONES.comA / 100,
      comisionB: INICIO_COMISIONES.comB / 100,
    });
    expect(Math.round(esperado.coste)).toBe(65552);

    idioma.valor = "es";
    const htmlEs = await renderServidor(await PaginaComisionesFondos(), "es");
    expect(htmlEs).toContain(`<h1>${calcEs.calc_comisiones_h1}</h1>`);
    expect(htmlEs).toContain(crearFormateadores("es").eur.format(esperado.coste));
    expect(htmlEs).toContain(calcEs.calc_como_titulo);
    expect(htmlEs).toContain(calcEs.calc_comisiones_nota);
    expect(htmlEs).toContain('"@type":"WebApplication"');
    expect(htmlEs).toContain('"@type":"BreadcrumbList"');
    expect(htmlEs).not.toMatch(/calc_[a-z_]+/);

    idioma.valor = "en";
    const htmlEn = await renderServidor(await PaginaComisionesFondos(), "en");
    expect(htmlEn).toContain(`<h1>${calcEn.calc_comisiones_h1}</h1>`);
    expect(htmlEn).toContain(crearFormateadores("en").eur.format(esperado.coste));
    expect(htmlEn).not.toMatch(/calc_[a-z_]+/);
  });

  it("las calculadoras de interés, ahorro y FIRE no muestran definiciones genéricas", async () => {
    idioma.valor = "es";
    const interes = await renderServidor(await PaginaInteresCompuesto(), "es");
    const objetivo = await renderServidor(await PaginaAhorroObjetivo(), "es");
    const fire = await renderServidor(await PaginaFire(), "es");

    expect(interes).not.toContain("Cuánto crece un ahorro cuando cada mes añades dinero");
    expect(interes).not.toContain("100 € dentro de 20 años");
    expect(objetivo).not.toContain("La aportación mensual que necesitas para llegar a una cantidad");
    expect(objetivo).not.toContain("El capital que ya tienes crece con la rentabilidad");
    expect(fire).not.toContain("Cuánto capital necesitas para que la cartera pague tus gastos");
    expect(fire).not.toContain("Con 2.000 € al mes");
  });

  it("el bloque de Vennett pinta los datos reales solo si hay demo y enlaza a estilo y Crear", async () => {
    idioma.valor = "es";
    const sinDemo = await renderServidor(await PaginaInteresCompuesto(), "es");
    expect(sinDemo).not.toContain('class="calc-vennett"');

    portada.valor = demoPortada();
    const paginas = [
      PaginaInteresCompuesto,
      PaginaAhorroObjetivo,
      PaginaFire,
      PaginaComisionesFondos,
      PaginaRentabilidadAnualizada,
    ];
    for (const pagina of paginas) {
      const html = await renderServidor(await pagina(), "es");
      expect(html).toContain('class="calc-vennett"');
      expect(html).toContain(calcEs.calc_vennett_titulo);
      expect(html).not.toMatch(/calc_[a-z_]+/);
    }

    const html = await renderServidor(await PaginaInteresCompuesto(), "es");
    expect(html).toContain("5.692");
    expect(html).toContain("412");
    expect(html).toContain("30 de noviembre de 2026");
    expect(html).toContain("Alfa SA");
    expect(html).toContain("Beta SA");
    expect(html).toContain("Gamma SA");
    expect(html).not.toContain("Delta SA");
    expect(html).toContain('href="/estrategias/estrategia-calidad"');
    expect(html).toContain('href="/crear"');

    idioma.valor = "en";
    const htmlEn = await renderServidor(await PaginaFire(), "en");
    expect(htmlEn).toContain(calcEn.calc_vennett_titulo);
    expect(htmlEn).toContain("Out of 5,692 companies, 412 pass");
    expect(htmlEn).toContain("November 30, 2026");
    expect(htmlEn).not.toMatch(/calc_[a-z_]+/);
  });

  it("rentabilidad anualizada pinta +8,76 % anual, +6,11 % real, fórmula y JSON-LD en es y en", async () => {
    const anual = rentabilidadAnualizada({
      inicial: INICIO_RENTABILIDAD.inicial,
      final: INICIO_RENTABILIDAD.final,
      anios: INICIO_RENTABILIDAD.anios,
    });
    const real = tasaReal(anual, INICIO_RENTABILIDAD.inflacion / 100);

    idioma.valor = "es";
    const htmlEs = await renderServidor(await PaginaRentabilidadAnualizada(), "es");
    const fmtEs = crearFormateadores("es");
    expect(fmtEs.pct(anual * 100)).toBe("8,76 %");
    expect(fmtEs.pct(real * 100)).toBe("6,11 %");
    expect(htmlEs).toContain(`<h1>${calcEs.calc_rentabilidad_h1}</h1>`);
    expect(htmlEs).toContain("+8,76 %");
    expect(htmlEs).toContain("+6,11 %");
    expect(htmlEs).toContain("<sup>1/años</sup>");
    expect(htmlEs).toContain(calcEs.calc_rentabilidad_nota);
    expect(htmlEs).toContain('"@type":"WebApplication"');
    expect(htmlEs).toContain('"@type":"BreadcrumbList"');
    expect(htmlEs).not.toMatch(/calc_[a-z_]+/);

    idioma.valor = "en";
    const htmlEn = await renderServidor(await PaginaRentabilidadAnualizada(), "en");
    expect(htmlEn).toContain(`<h1>${calcEn.calc_rentabilidad_h1}</h1>`);
    expect(htmlEn).toContain("+8.76 %");
    expect(htmlEn).toContain("+6.11 %");
    expect(htmlEn).toContain("<sup>1/years</sup>");
    expect(htmlEn).not.toMatch(/calc_[a-z_]+/);
  });
});

describe("preguntas frecuentes en las seis calculadoras", () => {
  const EJEMPLO_ACTIVOS_WEB = {
    moneda: "EUR",
    importe: 1000,
    ultimo_dato: "2026-12-14",
    activo: {
      ticker: "AAPL",
      nombre: "Apple Inc.",
      primer_dia: "2016-12-15",
      ultimo_dato: "2026-12-14",
      compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 75 },
      venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 243.85 },
      importe_final: 3420.5,
      ganancia: 2420.5,
      rentabilidad: 2.4205,
      rentabilidad_sin_dividendos: 2.31,
      dividendos_importe: 110.5,
      rentabilidad_usd: 2.25,
    },
    referencia: {
      ticker: "SPY",
      nombre: "SPDR S&P 500 ETF Trust",
      primer_dia: "2016-12-15",
      ultimo_dato: "2026-12-14",
      compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 324.87 },
      venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 584.64 },
      importe_final: 1980.2,
      ganancia: 980.2,
      rentabilidad: 0.9802,
      rentabilidad_sin_dividendos: 0.85,
      dividendos_importe: 130.2,
      rentabilidad_usd: 0.9,
    },
    diferencia: 1.4403,
    cambio: {
      ticker: "EURUSD=X",
      compra: { dia: "2020-01-02", tasa: 1.1193 },
      venta: { dia: "2025-01-02", tasa: 1.0321 },
      variacion: -0.0779,
    },
  };

  const pares = (prefijo: string, n: number): Array<[string, string]> =>
    Array.from({ length: n }, (_, i) => [`${prefijo}_faq${i + 1}_q`, `${prefijo}_faq${i + 1}_d`] as [string, string]);

  const CASOS = [
    { clave: "interes", pagina: PaginaInteresCompuesto, claves: pares("calc_interes", 3), conComo: false },
    { clave: "objetivo", pagina: PaginaAhorroObjetivo, claves: pares("calc_objetivo", 4), conComo: true },
    { clave: "fire", pagina: PaginaFire, claves: pares("calc_fire", 4), conComo: true },
    { clave: "comisiones", pagina: PaginaComisionesFondos, claves: pares("calc_comisiones", 4), conComo: true },
    { clave: "rentabilidad", pagina: PaginaRentabilidadAnualizada, claves: pares("calc_rentabilidad", 4), conComo: true },
    { clave: "activos", pagina: PaginaActivos, claves: pares("activos", 4), conComo: true },
  ] as const;

  function faqDelHtml(html: string) {
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
      const parsed = JSON.parse(m[1]) as Record<string, unknown> | Record<string, unknown>[];
      return Array.isArray(parsed) ? parsed : [parsed];
    });
    return scripts.find((s) => s["@type"] === "FAQPage") as
      | { mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }> }
      | undefined;
  }

  beforeEach(() => {
    disponibles.valor = true;
    portada.valor = null;
    ejemploActivosWeb.valor = { estado: "ok", resultado: EJEMPLO_ACTIVOS_WEB };
    catalogoActivosWeb.valor = {
      activos: [{ ticker: "AAPL", nombre: "Apple Inc.", tipo: "empresa", primer_dia: "2016-12-15" }],
      ultimo_dato: "2026-12-14",
    };
  });

  it("el mapa único reparte tres preguntas al interés y cuatro al resto", () => {
    expect(PREGUNTAS_POR_CALCULADORA).toEqual({
      interes: pares("calc_interes", 3),
      objetivo: pares("calc_objetivo", 4),
      fire: pares("calc_fire", 4),
      comisiones: pares("calc_comisiones", 4),
      rentabilidad: pares("calc_rentabilidad", 4),
      activos: pares("activos", 4),
    });
  });

  it.each(CASOS)("$clave pinta el FAQ tras «Cómo se calcula» y el JSON-LD espejo en es y en", async (caso) => {
    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      const cat = catalogos[lang] as Record<string, string>;
      const html = await renderServidor(await caso.pagina(), lang);
      const faq = caso.claves.map(([q, d]) => [cat[q], cat[d]] as const);
      expect(html).toContain(cat.calc_faq_titulo);
      for (const [q, d] of faq) {
        expect(q, caso.claves.join()).toBeTruthy();
        expect(html).toContain(q);
        expect(html).toContain(d);
      }
      expect(faqDelHtml(html)?.mainEntity).toEqual(
        faq.map(([q, d]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: d } })),
      );
      const iFaq = html.indexOf('class="calc-faq"');
      const iNota = html.indexOf('class="calc-nota"');
      expect(iFaq).toBeGreaterThan(-1);
      expect(iNota).toBeGreaterThan(iFaq);
      if (caso.conComo) expect(iFaq).toBeGreaterThan(html.indexOf(cat.calc_como_titulo));
      expect(html).not.toMatch(/calc_[a-z_]+/);
      if (caso.clave === "activos") expect(html).not.toMatch(/activos_[a-z_]+/);
    }
  });

  it("cada cifra de las respuestas sale de calculos.ts, sin copiarla a mano", () => {
    const compacto = (s: string) => s.replace(/[\s.,]/g, "");
    const redondeo1 = (x: number) => Math.round(x * 10) / 10;
    for (const lang of ["es", "en"] as const) {
      const cat = catalogos[lang] as Record<string, string>;
      const fmt = crearFormateadores(lang);
      const eur = (x: number) => compacto(fmt.eur.format(x));
      const pct = (x: number) => compacto(fmt.pct(x));
      const contiene = (clave: string, ...esperados: string[]) => {
        const texto = compacto(cat[clave]);
        for (const e of esperados) expect(texto, `${lang} ${clave}`).toContain(e);
      };

      // Comisiones: 10.000 € al 7 % antes de comisiones durante 30 años, 0 % frente a 1 %.
      const com = comisionesFondos({ capital: 10000, aporte: 0, tasaAnual: 0.07, anios: 30, comisionA: 0.01, comisionB: 0 });
      contiene(
        "calc_comisiones_faq1_d",
        eur(Math.round(com.fondoB.final)),
        eur(Math.round(com.fondoA.final)),
        eur(Math.round(com.coste)),
        pct(redondeo1((com.coste / com.fondoB.final) * 100)),
      );
      const bajada = comisionesFondos({ capital: 1000, aporte: 0, tasaAnual: -0.05, anios: 1, comisionA: 0.01, comisionB: 0 });
      expect(Math.round(bajada.fondoA.final)).toBe(940);
      contiene("calc_comisiones_faq3_d", pct(5), pct(1), pct(6));

      // Rentabilidad: valores de arranque y casos de las respuestas.
      const anualInicio = rentabilidadAnualizada(INICIO_RENTABILIDAD);
      contiene("calc_rentabilidad_faq1_d", eur(INICIO_RENTABILIDAD.inicial), eur(INICIO_RENTABILIDAD.final), pct((INICIO_RENTABILIDAD.final / INICIO_RENTABILIDAD.inicial - 1) * 100), pct(anualInicio * 100));
      const anualB = rentabilidadAnualizada({ inicial: 10000, final: 7500, anios: 2 });
      contiene("calc_rentabilidad_faq2_d", pct(50), eur(7500), pct(redondeo1(anualB * 100)));
      const anualC = rentabilidadAnualizada({ inicial: 100, final: 105, anios: 0.25 });
      contiene("calc_rentabilidad_faq3_d", pct(5), pct(redondeo1(anualC * 100)));
      expect(validarCampo(lang === "es" ? "0,25" : "0.25", { min: 0.1, max: 100 }, fmt, (c) => c).valor).toBe(0.25);

      // Objetivo: 100.000 € desde cero al 6 % y al 0 %, y su valor de hoy al 2,5 %.
      const a15 = Math.ceil(aporteNecesario({ capital: 0, tasaAnual: 0.06, anios: 15, objetivo: 100000 }));
      const a10 = Math.ceil(aporteNecesario({ capital: 0, tasaAnual: 0.06, anios: 10, objetivo: 100000 }));
      contiene("calc_objetivo_faq1_d", eur(100000), pct(6), eur(a15), eur(a10));
      const a0 = Math.ceil(aporteNecesario({ capital: 0, tasaAnual: 0, anios: 15, objetivo: 100000 }));
      contiene("calc_objetivo_faq2_d", pct(0), eur(100000), eur(a0));
      contiene("calc_objetivo_faq3_d", eur(100000), pct(2.5), eur(Math.round(valorPresente(100000, 0.025, 15))));

      // FIRE: 2.000 € al mes al 4 % y al 3 %.
      contiene("calc_fire_faq1_d", eur(2000), pct(4), eur(objetivoFire({ gastoMensual: 2000, retirada: 0.04 })), eur(24000));
      contiene("calc_fire_faq3_d", eur(objetivoFire({ gastoMensual: 2000, retirada: 0.04 })), eur(objetivoFire({ gastoMensual: 2000, retirada: 0.03 })), eur(2000), pct(3));
    }
  });
});

describe("metadatos", () => {
  beforeEach(() => {
    disponibles.valor = true;
  });

  const casos = [
    ["indice", metaIndice, null],
    ["interes-compuesto", metaInteres, "interes-compuesto"],
    ["ahorro-mensual-objetivo", metaObjetivo, "ahorro-mensual-objetivo"],
    ["fire", metaFire, "fire"],
    ["comisiones-fondos", metaComisiones, "comisiones-fondos"],
    ["rentabilidad-anualizada", metaRentabilidad, "rentabilidad-anualizada"],
  ] as const;

  it.each(casos)("%s cumple longitudes SEO y canonical/imagen en es y en", async (_nombre, fn, slug) => {
    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      const meta = await fn();
      const titulo = String(meta.title ?? "");
      const descripcion = String(meta.description ?? "");
      expect(titulo.length).toBeGreaterThanOrEqual(50);
      expect(titulo.length).toBeLessThanOrEqual(60);
      expect(descripcion.length).toBeGreaterThanOrEqual(140);
      expect(descripcion.length).toBeLessThanOrEqual(160);
      const canonicaEn: Record<string, string> = {
        "interes-compuesto": "/en/calculators/compound-interest",
        "ahorro-mensual-objetivo": "/en/calculators/monthly-savings-goal",
        fire: "/en/calculators/fire",
        "comisiones-fondos": "/en/calculators/fund-fees",
        "rentabilidad-anualizada": "/en/calculators/annualized-return",
      };
      expect(meta.alternates?.canonical).toContain(lang === "en" ? (canonicaEn[slug ?? ""] ?? "/en/calculators") : "/calculadoras");
      if (slug) {
        const imgs = meta.openGraph?.images;
        const primera = Array.isArray(imgs) ? imgs[0] : imgs;
        const urlImg = typeof primera === "string" ? primera : (primera as { url: string }).url;
        expect(urlImg).toBe(`https://vennett.app/calculadoras/${slug}/imagen${lang === "en" ? "?lang=en" : ""}`);
      }
    }
  });

  it("el índice emite alternate Markdown y adapta la descripción a cinco o seis calculadoras", async () => {
    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      disponibles.valor = true;
      const metaCon = await metaIndice();
      const rutaIndice = lang === "en" ? "/en/calculators" : "/calculadoras";
      expect(metaCon.alternates?.types).toEqual({ "text/markdown": `https://vennett.app${rutaIndice}.md` });
      expect(String(metaCon.description)).toMatch(lang === "es" ? /Seis calculadoras/ : /Six free calculators/);
      expect(String(metaCon.description)).toMatch(lang === "es" ? /activos/i : /stocks/i);

      disponibles.valor = false;
      const metaSin = await metaIndice();
      const descSin = String(metaSin.description ?? "");
      expect(descSin.length).toBeGreaterThanOrEqual(140);
      expect(descSin.length).toBeLessThanOrEqual(160);
      expect(descSin).toMatch(lang === "es" ? /Cinco calculadoras/ : /Five free calculators/);
      expect(descSin).not.toMatch(/activos|stocks|S&P/i);
    }
  });
});

describe("islas de cliente", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function montar(children: ReactNode, locale: "es" | "en" = "es") {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale={locale} messages={catalogos[locale]}>
          {children}
        </NextIntlClientProvider>,
      );
    });
  }

  it("el bloque de Vennett cambia de estilo y recalcula pasan y elegidas", async () => {
    const datos = {
      total: 5692,
      fecha: "2026-11-30",
      estilos: Object.fromEntries(
        ORDEN_ESTILOS.map((clave) => [
          clave,
          {
            pasan: PASAN[clave],
            elegidas: [
              { nombre: "Alfa SA", nota: 90 },
              { nombre: "Beta SA", nota: 85 },
            ],
          },
        ]),
      ),
    };
    await montar(<BloqueVennett datos={datos} />, "es");
    expect(container.textContent).toContain("412");
    expect(container.textContent).toContain("Alfa SA");

    const boton = [...container.querySelectorAll<HTMLButtonElement>(".calc-vennett-chip")].find(
      (b) => b.textContent === builderEs.builder_style_dividendo_titulo,
    )!;
    await act(async () => boton.click());

    expect(boton.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("350");
    expect(container.textContent).not.toContain("412");
  });

  it("el bloque de Vennett no pinta nada sin datos", async () => {
    await montar(<BloqueVennett datos={null} />, "es");
    expect(container.innerHTML).toBe("");
  });

  it("el bloque de Vennett formatea un timestamp ISO completo en America/New_York", async () => {
    const datos = {
      total: 5692,
      // 2026-12-01T02:00:00Z es todavía 30 de noviembre en Nueva York (UTC-5).
      fecha: "2026-12-01T02:00:00.123456+00:00",
      estilos: Object.fromEntries(
        ORDEN_ESTILOS.map((clave) => [clave, { pasan: PASAN[clave], elegidas: [{ nombre: "Alfa SA", nota: 90 }] }]),
      ),
    };
    await montar(<BloqueVennett datos={datos} />, "es");
    expect(container.textContent).toContain("30 de noviembre de 2026");
    expect(container.textContent).not.toContain("2026-12-01T02:00:00");

    await montar(<BloqueVennett datos={datos} />, "en");
    expect(container.textContent).toContain("November 30, 2026");
    expect(container.textContent).not.toContain("2026-12-01T02:00:00");
  });

  it("interés compuesto recalcula al cambiar la aportación y avisa si todo es cero", async () => {
    await montar(<CalculadoraInteres />, "es");
    const cifra = () => container.querySelector(".calc-cifra-xl")?.textContent ?? "";
    const inicial = cifra();
    expect(inicial).toBeTruthy();

    const aporteInput = container.querySelector<HTMLInputElement>("#aporte")!;
    await act(async () => cambiarCampo(aporteInput, "2000"));
    expect(cifra()).not.toBe(inicial);

    await act(async () => cambiarCampo(aporteInput, "0"));
    expect(container.querySelector(".calc-aviso")?.textContent).toBe(calcEs.calc_interes_aviso_cero);
  });

  it("interés compuesto permite mover la gráfica con el teclado", async () => {
    await montar(<CalculadoraInteres />, "es");
    const slider = container.querySelector<HTMLDivElement>('[role="slider"]')!;
    expect(slider.getAttribute("aria-valuenow")).toBe("20");
    await act(async () => {
      slider.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
  });

  it("ahorro mensual recalcula al cambiar el objetivo y muestra 0 si ya se alcanza", async () => {
    await montar(<CalculadoraObjetivo />, "es");
    const cifra = () => container.querySelector(".calc-cifra-xl")?.textContent ?? "";
    const inicial = cifra();

    const objetivoInput = container.querySelector<HTMLInputElement>("#objetivo")!;
    await act(async () => cambiarCampo(objetivoInput, "200000"));
    expect(cifra()).not.toBe(inicial);

    await act(async () => cambiarCampo(objetivoInput, "4000"));
    expect(container.querySelector(".calc-etiqueta")?.textContent).toBe(calcEs.calc_objetivo_etiqueta_ya);
  });

  it("FIRE recalcula el capital objetivo al cambiar el gasto mensual", async () => {
    await montar(<CalculadoraFire anioBase={2026} mesBase={11} />, "es");
    const fmt = crearFormateadores("es");
    expect(container.querySelector(".calc-cifra-xl")?.textContent).toBe(fmt.eur.format(600000));

    const gastoInput = container.querySelector<HTMLInputElement>("#gasto")!;
    await act(async () => cambiarCampo(gastoInput, "3000"));
    expect(container.querySelector(".calc-cifra-xl")?.textContent).toBe(fmt.eur.format(900000));
  });

  it("comisiones de fondos muestra 65.552 €, invierte el texto si A es más barato y avisa si comisión > tasa", async () => {
    await montar(<CalculadoraComisiones />, "es");
    const fmt = crearFormateadores("es");
    expect(container.querySelector(".calc-cifra-xl")?.textContent).toBe(fmt.eur.format(65552));
    expect(container.querySelector(".calc-etiqueta")?.textContent).toBe(calcEs.calc_comisiones_etiqueta_coste);

    const comAInput = container.querySelector<HTMLInputElement>("#comA")!;
    await act(async () => cambiarCampo(comAInput, "0,1"));
    expect(container.querySelector(".calc-etiqueta")?.textContent).toBe(calcEs.calc_comisiones_etiqueta_ganancia);

    await act(async () => cambiarCampo(comAInput, "8"));
    expect(container.querySelector(".calc-aviso")?.textContent).toBe(calcEs.calc_comisiones_aviso_mayor);
  });

  it("rentabilidad anualizada muestra +8,76 % y +6,11 % real y marca pérdidas con calc-malo", async () => {
    await montar(<CalculadoraRentabilidad />, "es");
    const cifra = () => container.querySelector(".calc-cifra-xl");
    expect(cifra()?.textContent).toBe("+8,76 %");
    expect(cifra()?.className).toContain("calc-bueno");
    expect(container.querySelector(".calc-equivale")?.textContent).toContain("+6,11 %");

    const finalInput = container.querySelector<HTMLInputElement>("#final")!;
    await act(async () => cambiarCampo(finalInput, "8000"));
    expect(cifra()?.textContent).toMatch(/^-/);
    expect(cifra()?.className).toContain("calc-malo");
  });
});
