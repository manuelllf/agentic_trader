import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { CALCULADORAS } from "./catalogo";
import { IconoCalculadora } from "./_ui/IconosCalc";
import "./_ui/calculadoras.css";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t("calc_indice_meta_titulo"),
    descripcion: t("calc_indice_meta_descripcion"),
    idioma,
    ruta: "/calculadoras",
  });
}

export default async function IndiceCalculadoras() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const prefijo = idioma === "en" ? "/en" : "";

  const datos = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${prefijo || "/"}` },
        { "@type": "ListItem", position: 2, name: t("calc_indice_titulo"), item: `${URL_PUBLICA}${prefijo}/calculadoras` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: t("calc_indice_titulo"),
      inLanguage: idioma,
      itemListElement: CALCULADORAS.map((c, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: t(c.claveNombre),
        url: `${URL_PUBLICA}${prefijo}${c.ruta}`,
      })),
    },
  ];

  return (
    <main className="calc-pagina">
      <div className="calc-contenedor">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <h1>{t("calc_indice_titulo")}</h1>
        <p className="calc-bajada">{t("calc_indice_bajada")}</p>

        <div className="calc-grid-tarjetas">
          {CALCULADORAS.map((c) => (
            <Link key={c.slug} className="calc-tarjeta" href={c.ruta}>
              <span className="calc-tile">
                <IconoCalculadora />
              </span>
              <h2>{t(c.claveNombre)}</h2>
              <p>{t(c.claveTarjetaDesc)}</p>
              <span className="calc-enlace-texto">{t("calc_indice_calcular")}</span>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
