import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA } from "@/lib/sitio";

export interface PasoMiga {
  nombre: string;
  ruta: string;
}

export function migasJsonLd(idioma: Locale, pasos: readonly PasoMiga[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[idioma] },
      ...pasos.map((paso, i) => ({
        "@type": "ListItem",
        position: i + 2,
        name: paso.nombre,
        item: urlsDeIdiomas(URL_PUBLICA, paso.ruta)[idioma],
      })),
    ],
  };
}

export function JsonLd({ datos }: { datos: unknown }) {
  return <script type="application/ld+json">{escaparJsonLd(datos)}</script>;
}
