import type { Locale } from "@vennett/liga-dominio";

// La política editorial cambia de slug en inglés; el resto conserva el español bajo /en.
const SLUGS_EN: Record<string, string> = {
  "/politica-editorial": "/editorial-policy",
};

/** Dirección web en el idioma de la app, como urlPaginaMcp pero para cualquier página. */
export function urlWeb(webUrl: string, idioma: Locale, ruta: string): string {
  const base = webUrl.replace(/\/+$/, "");
  const limpia = ruta === "/" ? "" : ruta;
  if (idioma !== "en") return `${base}${limpia}`;
  return `${base}/en${SLUGS_EN[ruta] ?? limpia}`;
}
