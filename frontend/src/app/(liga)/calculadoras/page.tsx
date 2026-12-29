import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { activosDisponibles } from "@/lib/liga/activos";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { calculadorasPublicadas } from "./catalogo";
import { IconoCalculadora } from "./_ui/IconosCalc";
import "./_ui/calculadoras.css";

export async function generateMetadata() {
  const [t, idioma, conActivos] = await Promise.all([getTranslations(), getLocale(), activosDisponibles()]);
  const n = calculadorasPublicadas(conActivos).length;
  return metadataCompartir({
    titulo: t("calc_indice_meta_titulo"),
    descripcion: t("calc_indice_meta_descripcion", { n }),
    idioma,
    ruta: "/calculadoras",
    markdown: true,
  });
}

export default async function IndiceCalculadoras() {
  const [t, locale, conActivos] = await Promise.all([getTranslations(), getLocale(), activosDisponibles()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const calculadoras = calculadorasPublicadas(conActivos);

  const datos = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[idioma] },
        { "@type": "ListItem", position: 2, name: t("calc_indice_titulo"), item: urlsDeIdiomas(URL_PUBLICA, "/calculadoras")[idioma] },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: t("calc_indice_titulo"),
      inLanguage: idioma,
      itemListElement: calculadoras.map((c, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: t(c.claveNombre),
        url: urlsDeIdiomas(URL_PUBLICA, c.ruta)[idioma],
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
          {calculadoras.map((c) => (
            <Link key={c.slug} prefetch={false} className="calc-tarjeta" href={c.ruta}>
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
