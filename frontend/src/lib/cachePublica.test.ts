import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIAS, GUIAS_GENERALES } from "../app/(liga)/aprender/guias";
import { ESTRATEGIAS_CASA } from "../app/(liga)/estrategias/casas";
import estilosJson from "../app/(liga)/estrategias/estilos.json";
import { PANTALLAS } from "../app/(liga)/pantallas/catalogo";
import { paginaPublicaIdioma, idiomaDeRuta } from "../i18n/locale";
import { RUTAS_CALCULADORAS, rutaEnIngles } from "../i18n/rutas";
import {
  cabeceraCdnCache,
  esCascaraApp,
  esPaginaPublicaCacheable,
  reglasCachePublica,
  ttlCachePublica,
} from "./cachePublica";

const RAIZ_APP = join(import.meta.dirname, "..", "app");

function buscarPaginas(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) return buscarPaginas(ruta);
    return entrada.name === "page.tsx" ? [ruta] : [];
  });
}

// Convierte un fichero de App Router en su ruta pública de ejemplo (sin grupos de carpetas).
function rutaDeFichero(fichero: string): string {
  const rel = relative(RAIZ_APP, fichero)
    .replace(/\\/g, "/")
    .replace(/\/page\.tsx$/, "")
    .replace(/^page\.tsx$/, "");
  const limpia = rel
    .split("/")
    .filter((seg) => seg && !seg.startsWith("("))
    .join("/");
  return limpia ? `/${limpia}` : "/";
}

// Páginas explícitamente excluidas de caché CDN (privadas, admin, acceso, OAuth, tokens o pantallas de app).
const NO_CACHEABLES = new Set([
  "/recuperar-acceso",
  "/admin",
  "/admin/alpha",
  "/admin/alpha/como-trabaja",
  "/admin/alpha/decisiones",
  "/admin/alpha/decisiones/[id]",
  "/admin/alpha/diario",
  "/admin/alpha/en-vivo",
  "/admin/alpha/fichas/[ticker]",
  "/admin/alpha/informes/[id]",
  "/admin/alpha/registro/[fecha]",
  "/admin/alpha/seguimiento",
  "/admin/blog",
  "/admin/blog/[id]",
  "/admin/blog/[id]/publicar",
  "/admin/blog/boletin",
  "/admin/blog/nuevo",
  "/admin/datos",
  "/admin/datos/escaneo",
  "/admin/datos/explorar",
  "/admin/liga",
  "/admin/liga/ajustes",
  "/admin/liga/analitica",
  "/admin/liga/auditoria",
  "/admin/liga/consultas",
  "/admin/liga/coste-ia",
  "/admin/liga/errores",
  "/admin/liga/jornadas",
  "/admin/liga/moderacion",
  "/admin/liga/premio",
  "/admin/liga/revisar",
  "/admin/liga/usuarios",
  "/admin/liga/usuarios/[id]",
  "/admin/omega",
  "/blog/boletin/baja",
  "/blog/boletin/confirmar",
  "/en/blog/newsletter/confirm",
  "/en/blog/newsletter/unsubscribe",
  "/criptico/baja",
  "/criptico/confirmar",
  "/en/criptico/confirm",
  "/en/criptico/unsubscribe",
  "/auth/callback",
  "/avisos-alta",
  "/cambiar-clave",
  "/completar",
  "/confirmar",
  "/crear",
  "/crear/[id]",
  "/cuenta/borrar",
  "/cuenta/clave",
  "/cuenta/datos",
  "/cuenta/legal",
  "/cuenta/nombre",
  "/cuenta/plan",
  "/cuenta/verificacion",
  "/entrar",
  "/muestrario",
  "/oauth/consent",
  "/recuperar",
  "/registrar",
  "/restablecer",
]);

function ejemplosDeRuta(rutaPlantilla: string): string[] {
  // Las carcasas de la app no tienen variante /en: su ruta es solo ella.
  if (esCascaraApp(rutaPlantilla)) return [rutaPlantilla];
  if (rutaPlantilla === "/pantallas") return ["/screener", "/en/screener"];
  if (rutaPlantilla === "/pantallas/[slug]") {
    return PANTALLAS.flatMap((p) => [`/screener/${p.slug}`, `/en/screener/${p.slugEn}`]);
  }
  if (rutaPlantilla === "/aprender/[guia]") {
    return [...GUIAS, ...GUIAS_GENERALES].flatMap((g) => {
      const es = `/aprender/${g.slug}`;
      return [es, rutaEnIngles(es)];
    });
  }
  if (rutaPlantilla === "/estrategias/[estrategia]") {
    return [
      ...ESTRATEGIAS_CASA.map((e) => `/estrategias/${e.slug}`),
      ...estilosJson.map((e) => `/estrategias/estrategia-${e.clave}`),
    ].flatMap((es) => [es, rutaEnIngles(es)]);
  }
  if (rutaPlantilla === "/blog/[slug]") return ["/blog/mi-articulo"];
  if (rutaPlantilla === "/en/blog/[slug]") return ["/en/blog/my-article"];
  if (rutaPlantilla === "/criptico/[numero]") return ["/criptico/12"];
  if (rutaPlantilla === "/en/criptico/[numero]") return ["/en/criptico/12"];
  if (rutaPlantilla.startsWith("/en/")) return [rutaPlantilla];
  if (rutaPlantilla.startsWith("/blog") || rutaPlantilla.startsWith("/criptico")) return [rutaPlantilla];
  return [rutaPlantilla, rutaEnIngles(rutaPlantilla)];
}

describe("cachePublica: lista blanca y TTL", () => {
  it("asigna 86400 a textos estáticos, legal, /mcp y guías sin llamadas a API", () => {
    const estaticas = [
      "/legal/aviso",
      "/legal/privacidad",
      "/legal/terminos",
      "/legal/cookies",
      "/legal/borrar-cuenta",
      "/quienes-somos",
      "/politica-editorial",
      "/contacto",
      "/mcp",
      ...GUIAS_GENERALES.filter((g) => g.clave !== "g8").map((g) => `/aprender/${g.slug}`),
    ];
    for (const ruta of estaticas) {
      for (const variante of [ruta, rutaEnIngles(ruta)]) {
        expect(ttlCachePublica(variante), variante).toBe(86400);
        expect(cabeceraCdnCache(variante), variante).toBe("public, s-maxage=86400, stale-while-revalidate=86400");
      }
    }
  });

  it("limita a 3600 (con swr=3600) las páginas con datos de mercado, liga o fallback 200 al caer el backend", () => {
    const dinamicas = [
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
      ...PANTALLAS.map((p) => `/screener/${p.slug}`),
    ];
    for (const ruta of dinamicas) {
      for (const variante of [ruta, rutaEnIngles(ruta)]) {
        expect(ttlCachePublica(variante), variante).toBe(3600);
        expect(cabeceraCdnCache(variante), variante).toBe("public, s-maxage=3600, stale-while-revalidate=3600");
      }
    }
    for (const ruta of ["/blog", "/en/blog", "/blog/un-articulo", "/en/blog/an-article", "/criptico/archivo", "/en/criptico/archive", "/criptico/12", "/en/criptico/12"]) {
      expect(ttlCachePublica(ruta), ruta).toBe(3600);
      expect(cabeceraCdnCache(ruta), ruta).toBe("public, s-maxage=3600, stale-while-revalidate=3600");
    }
  });

  it("asigna 300 (con swr=300) al críptico de hoy en ES y EN", () => {
    expect(ttlCachePublica("/criptico")).toBe(300);
    expect(ttlCachePublica("/en/criptico")).toBe(300);
    expect(cabeceraCdnCache("/criptico")).toBe("public, s-maxage=300, stale-while-revalidate=300");
    expect(cabeceraCdnCache("/en/criptico")).toBe("public, s-maxage=300, stale-while-revalidate=300");
  });

  it("nunca cachea rutas privadas, admin, acceso, OAuth, tokens, API, imágenes ni .md", () => {
    const prohibidas = [
      "/admin",
      "/admin/alpha",
      "/cuenta/clave",
      "/cuenta/datos",
      "/cuenta/legal",
      "/cuenta/nombre",
      "/cuenta/plan",
      "/cuenta/verificacion",
      "/cuenta/borrar",
      "/crear",
      "/crear/12",
      "/en/cuenta/clave",
      "/en/cuenta/borrar",
      "/muestrario",
      "/entrar",
      "/en/sign-in",
      "/registrar",
      "/en/sign-up",
      "/recuperar",
      "/en/recover",
      "/restablecer",
      "/recuperar-acceso",
      "/cambiar-clave",
      "/completar",
      "/confirmar",
      "/avisos-alta",
      "/auth/callback",
      "/oauth/consent",
      "/blog/boletin",
      "/blog/boletin/baja",
      "/blog/boletin/confirmar",
      "/en/blog/newsletter",
      "/en/blog/newsletter/confirm",
      "/en/blog/newsletter/unsubscribe",
      "/criptico/baja",
      "/criptico/confirmar",
      "/en/criptico/confirm",
      "/en/criptico/unsubscribe",
      "/criptico/0",
      "/criptico/12/imagen",
      "/en/criptico/12/imagen",
      "/blog/mi-articulo/imagen",
      "/en/blog/my-article/imagen",
      "/blog/mi-articulo.md",
      "/en/blog/my-article.md",
      "/aprender/que-es-vennett.md",
      "/en/learn/what-is-vennett.md",
      "/calculadoras/fire.md",
      "/en/calculators/fire.md",
      "/api/mcp",
      "/api/csp-report",
      "/api/salud",
      "/aprender/no-existe",
      "/estrategias/no-existe",
      "/screener/no-existe",
    ];
    for (const ruta of prohibidas) {
      expect(ttlCachePublica(ruta), ruta).toBeNull();
      expect(esPaginaPublicaCacheable(ruta), ruta).toBe(false);
    }
  });

  it("no incluye ningún comodín genérico ni reglas vacías en headers()", () => {
    const reglas = reglasCachePublica();
    expect(reglas.length).toBeGreaterThan(0);
    for (const regla of reglas) {
      expect(regla.source).not.toBe("/:path*");
      expect(regla.source).not.toBe("/en/:path*");
      expect(regla.missing).toEqual([{ type: "header", key: "rsc" }]);
      expect(regla.headers).toEqual([
        { key: "Vercel-CDN-Cache-Control", value: expect.stringMatching(/^public, s-maxage=(60|300|3600|86400), stale-while-revalidate=(60|300|3600|86400)$/) },
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
      ]);
    }
  });

  it("ninguna regla de cabecera alcanza una página que el proxy no trata como cacheable", () => {
    for (const ruta of ["/cuenta/clave", "/cuenta/datos", "/cuenta/borrar", "/cuenta/nombre", "/en/cuenta/clave"]) {
      const alcanzan = reglasCachePublica().filter((r) =>
        new RegExp(`^${r.source.replace(/:[a-z]+/gi, "[^/]+")}$`).test(ruta));
      expect(alcanzan.map((r) => r.source), ruta).toEqual([]);
    }
  });

  it("las carcasas de la app tienen TTL 60 y las sensibles de cuenta quedan fuera", () => {
    for (const ruta of ["/liga", "/mias", "/privadas", "/privadas/abc", "/cuenta", "/cuenta/avisos", "/cuenta/asistentes", "/ficha/est-1", "/en/liga", "/en/mias", "/en/privadas", "/en/privadas/abc", "/en/cuenta", "/en/cuenta/avisos", "/en/ficha/est-1"]) {
      expect(ttlCachePublica(ruta), ruta).toBe(60);
      expect(esCascaraApp(ruta), ruta).toBe(true);
    }
    for (const ruta of ["/cuenta/clave", "/cuenta/datos", "/cuenta/borrar"]) {
      expect(ttlCachePublica(ruta), ruta).toBeNull();
    }
  });

  it("todas las páginas cacheables tienen el idioma fijado por la ruta (sin cookie ni Accept-Language)", () => {
    for (const fichero of buscarPaginas(RAIZ_APP)) {
      const plantilla = rutaDeFichero(fichero);
      if (NO_CACHEABLES.has(plantilla)) continue;
      for (const ejemplo of ejemplosDeRuta(plantilla)) {
        // La carcasa fija su idioma en el rewrite del proxy (_idioma), no en la ruta.
        if (esCascaraApp(ejemplo)) continue;
        const fijadoPorRuta = idiomaDeRuta(ejemplo) !== null || paginaPublicaIdioma(ejemplo);
        expect(fijadoPorRuta, `${ejemplo} (desde ${plantilla})`).toBe(true);
      }
    }
  });

  it("guardia: toda page.tsx bajo src/app está clasificada como cacheable o explícitamente privada", () => {
    const sinClasificar: string[] = [];
    const malExcluidas: string[] = [];
    for (const fichero of buscarPaginas(RAIZ_APP)) {
      const plantilla = rutaDeFichero(fichero);
      const ejemplos = ejemplosDeRuta(plantilla);
      if (NO_CACHEABLES.has(plantilla)) {
        if (ejemplos.some((e) => esPaginaPublicaCacheable(e))) malExcluidas.push(plantilla);
      } else if (!ejemplos.every((e) => esPaginaPublicaCacheable(e))) {
        sinClasificar.push(plantilla);
      }
    }
    expect(sinClasificar, "páginas sin clasificar").toEqual([]);
    expect(malExcluidas, "páginas privadas que entran en caché").toEqual([]);
  });
});
