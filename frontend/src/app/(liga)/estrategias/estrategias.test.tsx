import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import estrategiasEs from "@vennett/textos/messages/es/estrategias.json";
import estrategiasEn from "@vennett/textos/messages/en/estrategias.json";
import learnEs from "@vennett/textos/messages/es/learn.json";
import learnEn from "@vennett/textos/messages/en/learn.json";
import landingEs from "@vennett/textos/messages/es/landing.json";
import landingEn from "@vennett/textos/messages/en/landing.json";
import builderEs from "@vennett/textos/messages/es/builder.json";
import builderEn from "@vennett/textos/messages/en/builder.json";
import appCrearEs from "@vennett/textos/messages/es/appCrear.json";
import appCrearEn from "@vennett/textos/messages/en/appCrear.json";
import { ESTRATEGIAS_CASA, estrategiaPorSlug, otrasEstrategias } from "./casas";
import { CuerpoEstrategia } from "./Cuerpos";
import { EstiloPagina } from "./EstiloPagina";
import PaginaEstrategia, { generateMetadata } from "./[estrategia]/page";
import { ESTILOS, estiloPorSlug, slugDeEstilo, valorRegla } from "./estilos";
import Estrategias from "./page";

const catalogos = vi.hoisted(() => ({ es: {} as Record<string, string>, en: {} as Record<string, string> }));
Object.assign(catalogos.es, estrategiasEs, learnEs, landingEs, builderEs, appCrearEs);
Object.assign(catalogos.en, estrategiasEn, learnEn, landingEn, builderEn, appCrearEn);
const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const portada = vi.hoisted(() => ({ valor: null as unknown }));

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/sitio", () => ({
  metadataCompartir: (p: { titulo: string; descripcion: string; ruta: string }) => ({ title: p.titulo, description: p.descripcion, ruta: p.ruta }),
  URL_PUBLICA: "https://vennett.app",
  AUTOR_PUBLICO: "Manuel Llao",
  LINKEDIN_AUTOR: "https://www.linkedin.com/in/manuel-llao-freire-a10b69278",
  LINK_X_AUTOR: "https://x.com/maanufr_",
}));
vi.mock("@/components/Enlace", () => ({ default: (p: { href: string; className?: string; children: unknown }) => <a href={p.href} className={p.className}>{p.children as never}</a> }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));

vi.mock("@/lib/liga/portada", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/portada")>();
  return { ...real, leerPortadaDemo: async () => portada.valor };
});

const traducir = () => createTranslator({ locale: "es", messages: catalogos.es });

// La criba es un componente de cliente: necesita el proveedor que en producción pone el layout.
const pintarEstilo = async (clave: string, lang: "es" | "en" = "es") => {
  idioma.valor = lang;
  const pagina = await EstiloPagina({ estilo: estiloPorSlug(slugDeEstilo(clave))! });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={catalogos[lang]}>{pagina}</NextIntlClientProvider>,
  );
};

const demoReal = (clave: string) => ({
  foto_id: 1, notas_del: "2026-11-30", total: 5692, anillos: [], semana: null,
  estilos: { [clave]: {
    pasan: 412, mapa: "", reglas: [],
    cinco: [],
    elegidas: ["Alfa SA", "Beta SA", "Gamma SA", "Delta SA", "Epsilon SA", "Zeta SA"].map((nombre, i) => ({ ticker: `T${i}`, nombre, rango: i, nota: 90 - i })),
  } },
});

describe("casas de estrategias", () => {
  it("cada estrategia tiene un slug distinto, una clave de casa y se busca por slug", () => {
    expect(new Set(ESTRATEGIAS_CASA.map(e => e.slug)).size).toBe(3);
    expect(estrategiaPorSlug("omega-caidas-fuertes")?.clave).toBe("omega");
    expect(estrategiaPorSlug("no-existe")).toBeUndefined();
  });

  it("el «Lee también» deja fuera la propia estrategia", () => {
    expect(otrasEstrategias("alpha-agente-ia").map(e => e.clave)).toEqual(["omega", "lambda"]);
  });
});

describe("textos de estrategias", () => {
  it("cada clave está en español y en inglés", () => {
    const claves = Object.keys(estrategiasEs);
    expect(Object.keys(estrategiasEn).sort()).toEqual([...claves].sort());
    for (const clave of claves) expect(clave.startsWith("estr_") || clave === "help_estrategias").toBe(true);
  });

  it("ninguna página muestra una clave sin traducir", () => {
    for (const e of ESTRATEGIAS_CASA) {
      const html = renderToStaticMarkup(<CuerpoEstrategia clave={e.clave} t={traducir() as never} />);
      expect(html).not.toMatch(/estr_|learn_/);
    }
  });
});

describe("páginas de estrategia", () => {
  it.each(ESTRATEGIAS_CASA.map(e => [e.slug, e.clave] as const))("%s tiene título, descripción y ruta propias", async (slug, clave) => {
    idioma.valor = "es";
    const meta = await generateMetadata({ params: Promise.resolve({ estrategia: slug }) });
    expect(meta.title).toBe(estrategiasEs[`estr_${clave}_titulo`]);
    expect(meta.description).toBe(estrategiasEs[`estr_${clave}_descripcion`]);
    expect((meta as { ruta?: string }).ruta).toBe(`/estrategias/${slug}`);
  });

  it("una ruta que no existe da 404", async () => {
    await expect(generateMetadata({ params: Promise.resolve({ estrategia: "no-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(PaginaEstrategia({ params: Promise.resolve({ estrategia: "no-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it.each(ESTRATEGIAS_CASA.map(e => [e.slug, e.clave] as const))("%s se pinta con su h1, su enlace a la liga y sus guías", async (slug, clave) => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: slug }) }));
    expect(html).toContain(`<h1>${estrategiasEs[`estr_${clave}_h1`]}</h1>`);
    expect(html).toContain('href="/liga"');
    expect(html).toContain('href="/estrategias"');
    expect(html).toContain('href="/registrar?next=/crear"');
    expect(html).toContain(">Crea la tuya</a>");
    expect(html).toContain('href="/aprender/comparar-cartera-con-el-sp-500"');
    expect(html).toContain('application/ld+json');
  });

  it("en inglés el enlace de la guía va con /en", async () => {
    idioma.valor = "en";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: "lambda-puntuacion" }) }));
    expect(html).toMatch(/<h1>Lambda: /);
    expect(html).toContain('href="/en/sign-up?next=/crear"');
    expect(html).toContain(">Build your own</a>");
    expect(html).not.toMatch(/estr_|learn_/);
  });

  it("la casa enseña autor visible con sus perfiles y Alpha sin las cifras inventadas de ejemplo", async () => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: "alpha-agente-ia" }) }));
    expect(html).toContain('class="autor-bloque"');
    expect(html).toContain("Manuel Llao");
    expect(html).toContain(estrategiasEs.estr_autor_creador);
    for (const url of [
      "https://www.linkedin.com/in/manuel-llao-freire-a10b69278",
      "https://x.com/maanufr_",
    ]) expect(html).toContain(`href="${url}"`);
    expect(html).not.toContain("github.com");
    expect(html).toContain('href="/quienes-somos"');
    expect(html).not.toContain("cuadro-resultado");
    expect(estrategiasEs).not.toHaveProperty("estr_ej_titulo");
  });
});

describe("hub de estrategias", () => {
  it("lista las tres estrategias y sus guías", async () => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await Estrategias());
    expect(html).toContain(`<h1>${estrategiasEs.estr_hub_h1}</h1>`);
    for (const e of ESTRATEGIAS_CASA) expect(html).toContain(`href="/estrategias/${e.slug}"`);
    expect(html).toContain('href="/aprender/leer-un-10-q"');
  });
});

describe("estilos", () => {
  it("cada estilo tiene su ruta y se encuentra por ella", () => {
    expect(new Set(ESTILOS.map(e => slugDeEstilo(e.clave))).size).toBe(8);
    for (const e of ESTILOS) expect(estiloPorSlug(slugDeEstilo(e.clave))?.clave).toBe(e.clave);
    expect(estiloPorSlug("estrategia-no-existe")).toBeUndefined();
  });

  it("los valores de las reglas se escriben como en la hoja de Crear", () => {
    const t = traducir() as never;
    const regla = (clave: string) => ESTILOS.flatMap(e => e.reglas).find(r => r.clave === clave)!;
    expect(valorRegla(regla("rentables"), t, "es")).toBe("mín. 15 %");
    expect(valorRegla(regla("barata"), t, "es")).toBe("máx. 25");
    expect(valorRegla(regla("payout"), t, "es")).toBe("máx. 80 %");
    expect(valorRegla(regla("caja_neta"), t, "es")).toBe("Sí");
    expect(valorRegla(ESTILOS[1].reglas[0], t, "es")).toBe("mín. 10000 M$");
    for (const r of ESTILOS.flatMap((e) => e.reglas)) expect(valorRegla(r, t, "es")).not.toBe("");
    expect(valorRegla(ESTILOS[6].reglas[0], t, "es")).toBe("300 a 2000 M$");
    // El título de la regla nombra estos tres sectores: si cambian, cambia el texto.
    expect(regla("solo_sectores").params.sectores).toEqual(["Consumer Defensive", "Healthcare", "Utilities"]);
    const tEn = createTranslator({ locale: "en", messages: catalogos.en }) as never;
    expect(valorRegla(ESTILOS[1].reglas[0], tEn, "en")).toBe("min. $10000M");
    expect(valorRegla(ESTILOS[6].reglas[0], tEn, "en")).toBe("$300M to $2000M");
  });

  it.each(ESTILOS.map(e => [e.clave] as const))("%s tiene título y descripción propios en la metadata", async (clave) => {
    idioma.valor = "es";
    const meta = await generateMetadata({ params: Promise.resolve({ estrategia: slugDeEstilo(clave) }) });
    expect(meta.title).toBe(catalogos.es[`estr_estilo_${clave}_titulo`]);
    expect(meta.description).toBe(catalogos.es[`estr_estilo_${clave}_descripcion`]);
    expect((meta as { ruta?: string }).ruta).toBe(`/estrategias/${slugDeEstilo(clave)}`);
  });

  it.each(ESTILOS.map(e => [e.clave] as const))("%s se pinta con título, tesis, autoría, reglas, pesos y botón de Crear sin cifras inventadas", async (clave) => {
    portada.valor = null;
    const html = await pintarEstilo(clave);
    expect(html).toContain(`<h1>${catalogos.es[`builder_style_${clave}_titulo`]}</h1>`);
    expect(html).toContain(`href="/registrar?next=%2Fcrear%3Festilo%3D${clave}"`);
    expect(html).not.toContain('href="/#tu-idea"');
    expect(html).toContain(`>${catalogos.es.estr_estilo_crear}</a>`);
    expect(html).toContain(catalogos.es[`estr_estilo_${clave}_tesis_titulo`]);
    expect(html).toContain(catalogos.es[`estr_estilo_${clave}_tesis_texto`]);
    expect(html).toContain('class="autor-bloque"');
    expect(html).not.toContain('class="cuadro-resultado"');
    expect(html).not.toContain("Empresa de ejemplo");
    expect(html).not.toContain("5.692");
    expect(html).not.toContain("dateModified");
    expect(html).toContain('href="/estrategias/estrategia-');
    expect(html).not.toMatch(/estr_|builder_|app_crear_|portada_criba/);
  });

  it("la página de un estilo muestra el bloque de autor y sus perfiles", async () => {
    portada.valor = null;
    const html = await pintarEstilo("calidad");
    expect(html).toContain('class="autor-bloque"');
    expect(html).toContain("Manuel Llao");
    expect(html).toContain(estrategiasEs.estr_autor_creador);
    for (const url of [
      "https://www.linkedin.com/in/manuel-llao-freire-a10b69278",
      "https://x.com/maanufr_",
    ]) expect(html).toContain(`href="${url}"`);
    expect(html).not.toContain("github.com");
    expect(html).toContain('href="/quienes-somos"');
  });

  it("en inglés la página de un estilo sale sin claves sin traducir", async () => {
    portada.valor = null;
    const html = await pintarEstilo("pequenas", "en");
    expect(html).toContain("<h1>Small with margins</h1>");
    expect(html).toContain(estrategiasEn.estr_criba_sin_datos_titulo);
    expect(html).not.toMatch(/estr_|builder_|app_crear_|portada_criba/);
  });

  it("en inglés el botón de crear lleva al registro con el estilo en el destino", async () => {
    portada.valor = null;
    const html = await pintarEstilo("dividendo", "en");
    expect(html).toContain('href="/en/sign-up?next=%2Fcrear%3Festilo%3Ddividendo"');
    expect(html).toContain(">Create with this style</a>");
    expect(html).not.toContain("#tu-idea");
  });

  it("en inglés con datos reales muestra la frescura y filas limpias sin texto repetido", async () => {
    portada.valor = demoReal("calidad");
    const html = await pintarEstilo("calidad", "en");
    expect(html).toContain("Scan from November 30");
    expect(html).toContain("Score 90.0");
    expect(html).not.toContain("criba-just");
    expect(html).not.toMatch(/estr_|builder_|app_crear_|portada_criba/);
  });

  it("lleva migas, el cuadro «Lo esencial» y los otros estilos como tarjetas", async () => {
    portada.valor = null;
    const html = await pintarEstilo("calidad");
    expect(html).toContain('<nav class="migas" aria-label="Migas"><a href="/estrategias">Estrategias</a>');
    expect(html).toContain("<span>Estilo</span>");
    expect(html).toContain('class="lo-esencial"');
    expect(html.match(/class="tarjeta enlace-tarjeta"/g)).toHaveLength(7);
    expect(html).not.toContain(`href="/estrategias/${slugDeEstilo("calidad")}" class="tarjeta`);
    expect(html).toContain(estrategiasEs.estr_estilo_ver_reglas);
  });

  it("la criba usa los datos reales de la foto, con frescura y fecha en el JSON-LD, sin texto repetido por fila", async () => {
    portada.valor = demoReal("calidad");
    const html = await pintarEstilo("calidad");
    expect(html).toContain("De 5.692 empresas a 5");
    expect(html).toContain(">412<");
    expect(html).toContain("Alfa SA");
    expect(html).not.toContain("Zeta SA");
    expect(html).toContain("Foto del 30 de noviembre");
    expect(html).toContain("Escaneo del 30 de noviembre");
    expect(html).not.toContain("criba-just");
    expect(html).not.toContain("supera las reglas de");
    expect(html).toContain('"dateModified":"2026-11-30"');
    expect(html).not.toContain('class="etiqueta-ej"');
    expect(html).not.toContain("Empresa de ejemplo");
  });

  it("sin datos de la API la criba muestra un aviso sin cifras inventadas", async () => {
    portada.valor = null;
    const html = await pintarEstilo("calidad");
    expect(html).toContain(estrategiasEs.estr_criba_sin_datos_titulo);
    expect(html).toContain(estrategiasEs.estr_criba_sin_datos_texto);
    expect(html).not.toContain("5.692");
    expect(html).not.toContain("Empresa de ejemplo");
    expect(html).not.toContain('class="etiqueta-ej"');
  });

  it("Omega ya no muestra «Un hueco, paso a paso» ni «Cómo se mide», que no están en la maqueta", async () => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: "omega-caidas-fuertes" }) }));
    expect(html).not.toContain("Un hueco, paso a paso");
    expect(html).not.toContain("Cómo se mide");
    expect(html).toContain("<span>De la casa</span>");
    expect(html).toContain("Ejemplo inventado. Entra a 100 $");
    expect(estrategiasEs).not.toHaveProperty("estr_omega_hueco");
    expect(estrategiasEn).not.toHaveProperty("estr_omega_mide_t");
  });

  it("el hub enlaza todos los estilos además de las casas", async () => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await Estrategias());
    for (const e of ESTILOS) expect(html).toContain(`href="/estrategias/${slugDeEstilo(e.clave)}"`);
    expect(html).toContain(`<h2 class="pg-sec">${estrategiasEs.estr_hub_grupo_estilos}</h2>`);
  });
});
