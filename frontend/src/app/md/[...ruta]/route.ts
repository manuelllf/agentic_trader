import { NextResponse, type NextRequest } from "next/server";
import { CABECERA_IDIOMA_RUTA, normalizeLocale, type Locale } from "@/i18n/locale";
import { leerCiclo, leerMercado } from "@/lib/aprender";
import { leerPublicado } from "@/lib/blog/publico";
import { activosDisponibles, leerCatalogoActivos, leerEjemploActivos } from "@/lib/liga/activos";
import { markdownArticulo } from "@/lib/markdown/blog";
import { markdownCalculadora, markdownIndiceCalculadoras } from "@/lib/markdown/calculadoras";
import { markdownGuia } from "@/lib/markdown/guias";
import { traductorMarkdown } from "@/lib/markdown/traductor";
import { GUIAS_GENERALES, todasLasGuias } from "@/app/(liga)/aprender/guias";
import { calculadoraPorSlug } from "@/app/(liga)/calculadoras/catalogo";

export const dynamic = "force-dynamic";

const CACHE_ESTATICO = "public, s-maxage=3600, stale-while-revalidate=86400";
const CACHE_DINAMICO = "public, s-maxage=300, stale-while-revalidate=3600";
const CACHE_ACTIVOS = "public, s-maxage=600, stale-while-revalidate=3600";

function respuestaMd(cuerpo: string, idioma: Locale, cache: string): NextResponse {
  return new NextResponse(cuerpo, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Language": idioma,
      "Cache-Control": cache,
    },
  });
}

function noEncontrado(): NextResponse {
  return new NextResponse("Not Found\n", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

type Contexto = { params: Promise<{ ruta: string[] }> };

export async function GET(request: NextRequest, { params }: Contexto): Promise<NextResponse> {
  const { ruta } = await params;
  const idioma: Locale = normalizeLocale(request.headers.get(CABECERA_IDIOMA_RUTA)) ?? "es";

  if (ruta.length === 1 && ruta[0] === "calculadoras") {
    const [t, conActivos] = await Promise.all([traductorMarkdown(idioma), activosDisponibles()]);
    return respuestaMd(markdownIndiceCalculadoras({ idioma, t, conActivos }), idioma, CACHE_ACTIVOS);
  }

  if (ruta.length === 2 && ruta[0] === "calculadoras") {
    const slug = ruta[1];
    if (!calculadoraPorSlug(slug)) return noEncontrado();

    if (slug === "activos") {
      const [t, ejemplo, catalogo] = await Promise.all([
        traductorMarkdown(idioma),
        leerEjemploActivos("EUR"),
        leerCatalogoActivos(),
      ]);
      // Misma regla que la página HTML: sin datos reales o apagada, 404.
      if (!ejemplo || ejemplo.estado !== "ok" || !ejemplo.resultado || !catalogo || catalogo.activos.length === 0) {
        return noEncontrado();
      }
      const md = markdownCalculadora({ slug, idioma, t, ejemploActivos: ejemplo.resultado });
      return md ? respuestaMd(md, idioma, CACHE_ACTIVOS) : noEncontrado();
    }

    const [t, conActivos] = await Promise.all([traductorMarkdown(idioma), activosDisponibles()]);
    const md = markdownCalculadora({ slug, idioma, t, conActivos });
    return md ? respuestaMd(md, idioma, CACHE_ESTATICO) : noEncontrado();
  }

  if (ruta.length === 2 && ruta[0] === "aprender") {
    const slug = ruta[1];
    const guia = todasLasGuias().find((g) => g.slug === slug);
    if (!guia) return noEncontrado();

    const esGeneral = GUIAS_GENERALES.some((g) => g.slug === slug);
    const [t, ciclo, mercado] = await Promise.all([
      traductorMarkdown(idioma),
      esGeneral ? Promise.resolve(null) : leerCiclo(),
      guia.clave === "g2" ? leerMercado() : Promise.resolve(null),
    ]);
    const md = markdownGuia({ slug, idioma, t, ciclo, mercado });
    return md ? respuestaMd(md, idioma, CACHE_DINAMICO) : noEncontrado();
  }

  if (ruta.length === 2 && ruta[0] === "blog") {
    const slug = ruta[1];
    let articulo;
    try {
      articulo = await leerPublicado(slug, idioma);
    } catch {
      return new NextResponse("Service Unavailable\n", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (!articulo) return noEncontrado();
    const t = await traductorMarkdown(idioma);
    return respuestaMd(markdownArticulo({ articulo, idioma, t }), idioma, CACHE_DINAMICO);
  }

  return noEncontrado();
}
