import { NextResponse } from "next/server";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { leerIndicePantallas } from "@/app/(liga)/pantallas/datos";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { URL_PUBLICA } from "@/lib/sitio";

export const dynamic = "force-dynamic";

// Sub-sitemap de pantallas: índice y detalles disponibles, cada uno con su pareja de idioma.
function escaparXml(texto: string): string {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function entradas(ruta: string, ultimoEscaneo: string | null): string[] {
  const urls = urlsDeIdiomas(URL_PUBLICA, ruta);
  return (["es", "en"] as const).map((idioma) => [
    "<url>",
    `<loc>${escaparXml(urls[idioma])}</loc>`,
    ...(ultimoEscaneo ? [`<lastmod>${escaparXml(ultimoEscaneo)}</lastmod>`] : []),
    `<xhtml:link rel="alternate" hreflang="es" href="${escaparXml(urls.es)}"/>`,
    `<xhtml:link rel="alternate" hreflang="en" href="${escaparXml(urls.en)}"/>`,
    `<xhtml:link rel="alternate" hreflang="x-default" href="${escaparXml(urls.en)}"/>`,
    "</url>",
  ].join(""));
}

export async function GET(): Promise<NextResponse> {
  const rutas = [
    "/screener",
    ...PANTALLAS.filter((p) => p.disponible).map((p) => `/screener/${p.slug}`),
  ];
  const ultimoEscaneo = (await leerIndicePantallas().catch(() => null))?.ultimo_escaneo ?? null;
  const cuerpo = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...rutas.flatMap((ruta) => entradas(ruta, ultimoEscaneo)),
    "</urlset>",
    "",
  ].join("\n");
  return new NextResponse(cuerpo, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
