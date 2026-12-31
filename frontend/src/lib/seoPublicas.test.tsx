import type { Metadata } from "next";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { loadMessages } from "@/i18n/messages";
import type { Locale } from "@/i18n/locale";
import { quitarIdioma } from "@/i18n/rutas";
import { URL_PUBLICA } from "@/lib/sitio";
import { generateMetadata as metaPortada } from "@/app/(liga)/page";
import { generateMetadata as metaComoFunciona } from "@/app/(liga)/como-funciona/page";
import Aprender, { generateMetadata as metaAprender } from "@/app/(liga)/aprender/page";
import PaginaGuia, { generateMetadata as metaGuia } from "@/app/(liga)/aprender/[guia]/page";
import { generateMetadata as metaEstrategias } from "@/app/(liga)/estrategias/page";
import { generateMetadata as metaEstrategia } from "@/app/(liga)/estrategias/[estrategia]/page";
import IndiceCalculadoras, { generateMetadata as metaCalculadoras } from "@/app/(liga)/calculadoras/page";
import PaginaInteres, { generateMetadata as metaInteres } from "@/app/(liga)/calculadoras/interes-compuesto/page";
import PaginaObjetivo, { generateMetadata as metaObjetivo } from "@/app/(liga)/calculadoras/ahorro-mensual-objetivo/page";
import PaginaFire, { generateMetadata as metaFire } from "@/app/(liga)/calculadoras/fire/page";
import PaginaComisiones, { generateMetadata as metaComisiones } from "@/app/(liga)/calculadoras/comisiones-fondos/page";
import PaginaRentabilidad, { generateMetadata as metaRentabilidad } from "@/app/(liga)/calculadoras/rentabilidad-anualizada/page";
import { generateMetadata as metaActivos } from "@/app/(liga)/calculadoras/activos/page";
import { generateMetadata as metaAviso } from "@/app/(liga)/legal/aviso/page";
import { generateMetadata as metaPrivacidad } from "@/app/(liga)/legal/privacidad/page";
import { generateMetadata as metaTerminos } from "@/app/(liga)/legal/terminos/page";
import { generateMetadata as metaCookies } from "@/app/(liga)/legal/cookies/page";
import { generateMetadata as metaBorrarCuenta } from "@/app/(liga)/legal/borrar-cuenta/page";
import { generateMetadata as metaPantallas } from "@/app/(liga)/pantallas/page";
import { generateMetadata as metaPantalla } from "@/app/(liga)/pantallas/[slug]/page";
import { generateMetadata as metaLiga } from "@/app/(liga)/liga/layout";
import { generateMetadata as metaQuienesSomos } from "@/app/(liga)/quienes-somos/page";
import { generateMetadata as metaPoliticaEditorial } from "@/app/(liga)/politica-editorial/page";
import { generateMetadata as metaContacto } from "@/app/(liga)/contacto/page";
import { generateMetadata as metaMcp } from "@/app/(liga)/mcp/page";
import { metadataBlog } from "@/app/(blog)/_blog/paginas";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";

const estado = vi.hoisted(() => ({ idioma: "es" as Locale }));
const catalogos = vi.hoisted(() => ({ es: null as Record<string, string> | null, en: null as Record<string, string> | null }));

vi.mock("next-intl/server", () => ({
  getLocale: async () => estado.idioma,
  getTranslations: async () => {
    const messages = catalogos[estado.idioma]!;
    return createTranslator({ locale: estado.idioma, messages });
  },
}));
vi.mock("@/lib/blog/publico", async orig => ({
  ...(await orig<typeof import("@/lib/blog/publico")>()),
  listarPublicados: async () => [],
}));
vi.mock("@/lib/criptico/publico", async orig => ({
  ...(await orig<typeof import("@/lib/criptico/publico")>()),
  listarPublicados: async () => [],
}));
vi.mock("@/lib/liga/activos", async orig => ({
  ...(await orig<typeof import("@/lib/liga/activos")>()),
  activosDisponibles: async () => false,
}));
// Componentes de servidor asíncronos: renderToStaticMarkup no los resuelve y no aportan h1.
vi.mock("@/app/(liga)/calculadoras/_ui/Relacionadas", () => ({ Relacionadas: () => null }));
vi.mock("@/app/(liga)/calculadoras/_ui/ArticulosCalculadora", () => ({ ArticulosCalculadora: () => null }));
vi.mock("@/lib/aprender", async orig => ({
  ...(await orig<typeof import("@/lib/aprender")>()),
  leerCiclo: async () => null,
  leerMercado: async () => null,
}));
vi.mock("@/app/(liga)/_sesion/SesionContext", () => ({
  useSesion: () => ({ estado: "fuera" }),
}));
vi.mock("@/app/(liga)/legal/datos", () => ({
  Contacto: () => <a href="mailto:hola@vennett.app">correo</a>,
}));

async function cargarCatalogos() {
  if (!catalogos.es) catalogos.es = (await loadMessages("es", "public")) as Record<string, string>;
  if (!catalogos.en) catalogos.en = (await loadMessages("en", "public")) as Record<string, string>;
}

async function metadataDeRuta(rutaBase: string, idioma: Locale): Promise<Metadata> {
  estado.idioma = idioma;
  const mapaFijo: Record<string, () => Promise<Metadata>> = {
    "/": metaPortada,
    "/como-funciona": metaComoFunciona,
    "/aprender": metaAprender,
    "/estrategias": metaEstrategias,
    "/calculadoras": metaCalculadoras,
    "/calculadoras/interes-compuesto": metaInteres,
    "/calculadoras/ahorro-mensual-objetivo": metaObjetivo,
    "/calculadoras/fire": metaFire,
    "/calculadoras/comisiones-fondos": metaComisiones,
    "/calculadoras/rentabilidad-anualizada": metaRentabilidad,
    "/calculadoras/activos": metaActivos,
    "/legal/aviso": metaAviso,
    "/legal/privacidad": metaPrivacidad,
    "/legal/terminos": metaTerminos,
    "/legal/cookies": metaCookies,
    "/legal/borrar-cuenta": metaBorrarCuenta,
    "/screener": metaPantallas,
    "/liga": metaLiga,
    "/quienes-somos": metaQuienesSomos,
    "/politica-editorial": metaPoliticaEditorial,
    "/contacto": metaContacto,
    "/mcp": metaMcp,
    "/blog": () => metadataBlog(idioma),
  };
  if (rutaBase in mapaFijo) return mapaFijo[rutaBase]();
  if (rutaBase.startsWith("/aprender/")) {
    return metaGuia({ params: Promise.resolve({ guia: rutaBase.slice("/aprender/".length) }) });
  }
  if (rutaBase.startsWith("/estrategias/")) {
    return metaEstrategia({ params: Promise.resolve({ estrategia: rutaBase.slice("/estrategias/".length) }) });
  }
  if (rutaBase.startsWith("/screener/")) {
    return metaPantalla({ params: Promise.resolve({ slug: rutaBase.slice("/screener/".length) }) });
  }
  throw new Error(`Ruta del sitemap sin mapeo en seoPublicas.test: ${rutaBase}`);
}

describe("SEO de rutas públicas del sitemap", () => {
  it("todas las rutas del sitemap tienen canonical propio, title y description en rango y sin rayas", async () => {
    await cargarCatalogos();
    const entradas = await sitemap();
    expect(entradas.length).toBeGreaterThan(0);
    const urlsDelSitemap = new Set(entradas.map(entrada => entrada.url));

    for (const entrada of entradas) {
      const rutaConIdioma = entrada.url.replace(URL_PUBLICA, "") || "/";
      const idioma: Locale = rutaConIdioma === "/en" || rutaConIdioma.startsWith("/en/") ? "en" : "es";
      const rutaBase = quitarIdioma(rutaConIdioma);
      const meta = await metadataDeRuta(rutaBase, idioma);

      const titulo = typeof meta.title === "string" ? meta.title : "";
      const descripcion = meta.description ?? "";
      const canonica = meta.alternates?.canonical;

      expect(canonica, `canonical de ${entrada.url}`).toBe(entrada.url);
      expect(meta.alternates?.languages, `hreflang de ${entrada.url}`).toBeDefined();
      const languages = meta.alternates?.languages as Record<string, string | undefined> | undefined;
      expect(languages?.["x-default"], `x-default de ${entrada.url}`).toBe(languages?.en);
      expect(urlsDelSitemap.has(languages?.["x-default"] ?? ""), `x-default en el sitemap para ${entrada.url}`).toBe(true);
      expect(titulo.length, `title "${titulo}" (${titulo.length}) en ${entrada.url}`).toBeGreaterThanOrEqual(10);
      expect(titulo.length, `title "${titulo}" (${titulo.length}) en ${entrada.url}`).toBeLessThanOrEqual(70);
      expect(descripcion.length, `description "${descripcion}" (${descripcion.length}) en ${entrada.url}`).toBeGreaterThanOrEqual(30);
      expect(descripcion.length, `description "${descripcion}" (${descripcion.length}) en ${entrada.url}`).toBeLessThanOrEqual(185);
      if (rutaBase.startsWith("/calculadoras")) {
        expect(titulo.length, `title calculadora "${titulo}" (${titulo.length}) en ${entrada.url}`).toBeGreaterThanOrEqual(45);
        expect(titulo.length, `title calculadora "${titulo}" (${titulo.length}) en ${entrada.url}`).toBeLessThanOrEqual(65);
        expect(descripcion.length, `description calculadora "${descripcion}" (${descripcion.length}) en ${entrada.url}`).toBeGreaterThanOrEqual(120);
        expect(descripcion.length, `description calculadora "${descripcion}" (${descripcion.length}) en ${entrada.url}`).toBeLessThanOrEqual(165);
      }
      expect(titulo, `raya en title de ${entrada.url}`).not.toMatch(/[—–]/);
      expect(descripcion, `raya en description de ${entrada.url}`).not.toMatch(/[—–]/);
    }
  });

  it("Aprender, todas sus guías y las calculadoras sin red renderizan exactamente un h1", async () => {
    await cargarCatalogos();
    estado.idioma = "es";
    const paginas: Array<[string, () => Promise<React.JSX.Element>]> = [
      ["/aprender", () => Aprender()],
      ...todasLasGuias().map((g): [string, () => Promise<React.JSX.Element>] => [
        `/aprender/${g.slug}`,
        () => PaginaGuia({ params: Promise.resolve({ guia: g.slug }) }),
      ]),
      ["/calculadoras", () => IndiceCalculadoras()],
      ["/calculadoras/interes-compuesto", () => PaginaInteres()],
      ["/calculadoras/ahorro-mensual-objetivo", () => PaginaObjetivo()],
      ["/calculadoras/fire", () => PaginaFire()],
      ["/calculadoras/comisiones-fondos", () => PaginaComisiones()],
      ["/calculadoras/rentabilidad-anualizada", () => PaginaRentabilidad()],
    ];

    for (const [ruta, renderizar] of paginas) {
      const elemento = await renderizar();
      const html = renderToStaticMarkup(
        <NextIntlClientProvider locale="es" timeZone="Europe/Madrid" messages={catalogos.es!}>
          {elemento}
        </NextIntlClientProvider>,
      );
      const h1s = html.match(/<h1\b[^>]*>/g) ?? [];
      expect(h1s, `número de <h1> en ${ruta}`).toHaveLength(1);
    }
  });
});
