import type { MetadataRoute } from "next";
import { FECHA_SITIO, URL_PUBLICA } from "@/lib/sitio";
import { RUTAS_CALCULADORAS, urlsDeIdiomas } from "@/i18n/rutas";
import { listarPublicados } from "@/lib/blog/publico";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";
import { ESTRATEGIAS_CASA } from "@/app/(liga)/estrategias/casas";
import { ESTILOS, slugDeEstilo } from "@/app/(liga)/estrategias/estilos";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { listarPublicados as listarCripticos } from "@/lib/criptico/publico";
import { activosDisponibles } from "@/lib/liga/activos";
import { asistentesMcpHabilitado } from "@/app/(liga)/cuenta/asistentes/habilitado";

// Se genera por petición: la compilación no tiene API. La caché de las llamadas dura cinco minutos.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [es, en, cripticos, conActivos] = await Promise.all([
    listarPublicados("es").catch(() => []), listarPublicados("en").catch(() => []),
    Promise.all([listarCripticos("es"), listarCripticos("en")]).catch(() => [[], []]),
    activosDisponibles(),
  ]);
  const rutasCalculadoras = conActivos
    ? RUTAS_CALCULADORAS
    : RUTAS_CALCULADORAS.filter((r) => r !== "/calculadoras/activos");
  const fijas = ["/", "/como-funciona", "/aprender", ...todasLasGuias().map(g => `/aprender/${g.slug}`),
    "/estrategias", ...ESTRATEGIAS_CASA.map(e => `/estrategias/${e.slug}`),
    ...ESTILOS.map(e => `/estrategias/${slugDeEstilo(e.clave)}`),
    ...rutasCalculadoras,
    "/screener", ...PANTALLAS.filter(p => p.disponible).map(p => `/screener/${p.slug}`),
    "/legal/aviso", "/legal/privacidad", "/legal/terminos", "/legal/cookies", "/legal/borrar-cuenta", "/liga",
    "/quienes-somos", "/politica-editorial",
    ...(asistentesMcpHabilitado() ? ["/mcp"] : [])]
    .flatMap(ruta => {
      // Cada página se lista en sus dos idiomas, y las dos entradas se anuncian entre sí.
      const urls = urlsDeIdiomas(URL_PUBLICA, ruta);
      const alternates = { languages: { es: urls.es, en: urls.en, "x-default": urls.es } };
      return [{ url: urls.es, lastModified: FECHA_SITIO, alternates }, { url: urls.en, lastModified: FECHA_SITIO, alternates }];
    });
  const slugsEs = new Set(es.map(a => a.slug));
  const slugsEn = new Set(en.map(a => a.slug));
  const entrada = (idioma: "es" | "en", slug?: string, fecha: string = FECHA_SITIO): MetadataRoute.Sitemap[number] => {
    const sufijo = slug ? `/${encodeURIComponent(slug)}` : "";
    // Google ignora el conjunto hreflang si apunta a un 404: solo se anuncia la pareja cuando existe en ambos idiomas.
    const tieneAmbos = !slug || (slugsEs.has(slug) && slugsEn.has(slug));
    return {
      url: `${URL_PUBLICA}${idioma === "en" ? "/en" : ""}/blog${sufijo}`,
      lastModified: fecha,
      ...(tieneAmbos && {
        alternates: {
          languages: {
            es: `${URL_PUBLICA}/blog${sufijo}`,
            en: `${URL_PUBLICA}/en/blog${sufijo}`,
            "x-default": `${URL_PUBLICA}/blog${sufijo}`,
          },
        },
      }),
    };
  };
  const archivo = cripticos.flatMap((indice, i) => indice.map(a => ({
    url: `${URL_PUBLICA}${i === 0 ? "" : "/en"}/criptico/${a.numero}`, lastModified: a.fecha,
  })));
  // La portada de cada idioma solo se anuncia si ya tiene algún acertijo publicado.
  const portadas = [0, 1].filter(i => cripticos[i].length > 0)
    .map(i => ({ url: `${URL_PUBLICA}${i === 0 ? "" : "/en"}/criptico`, lastModified: cripticos[i].at(-1)?.fecha ?? FECHA_SITIO }));
  // El archivo se anuncia con la fecha del último acertijo, que es cuando cambia.
  const listas = [0, 1].filter(i => cripticos[i].length > 0)
    .map(i => ({ url: `${URL_PUBLICA}${i === 0 ? "" : "/en"}/criptico/${i === 0 ? "archivo" : "archive"}`, lastModified: cripticos[i].at(-1)?.fecha }));
  return [...fijas, entrada("es", undefined, es[0]?.publicado_en), entrada("en", undefined, en[0]?.publicado_en),
    ...es.map(a => entrada("es", a.slug, a.publicado_en)), ...en.map(a => entrada("en", a.slug, a.publicado_en)),
    ...portadas, ...listas, ...archivo];
}
