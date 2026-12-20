import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { FAMILIAS, PANTALLAS, claveTexto } from "./catalogo";
import { leerIndicePantallas } from "./datos";
import { formatearMesAnio } from "./_ui/formato";
import { IconoFamilia } from "./_ui/Icono";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t("pantallas_indice_meta_titulo"),
    descripcion: t("pantallas_indice_meta_descripcion"),
    idioma,
    ruta: "/screener",
  });
}

export default async function IndicePantallas() {
  const [t, locale, datos] = await Promise.all([
    getTranslations(), getLocale(), leerIndicePantallas(),
  ]);
  const idioma = normalizeLocale(locale) ?? "es";
  const disponibles = PANTALLAS.filter((p) => p.disponible);
  const datosJson = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[idioma] },
        {
          "@type": "ListItem", position: 2, name: t("pantallas_indice_titulo"),
          item: urlsDeIdiomas(URL_PUBLICA, "/screener")[idioma],
        },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: t("pantallas_indice_titulo"),
      inLanguage: idioma,
      itemListElement: disponibles.map((p, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: t(claveTexto(p.id, "titulo")),
        url: urlsDeIdiomas(URL_PUBLICA, `/screener/${p.slug}`)[idioma],
      })),
    },
  ];
  const avisoDatos = datos?.ultimo_escaneo
    ? t("pantallas_indice_aviso_datos", { fecha: formatearMesAnio(datos.ultimo_escaneo, idioma) })
    : t("pantallas_indice_aviso_sin_datos");

  return (
    <div className="bloque-pub pant-pagina">
      <main className="calc-pagina">
        <div className="calc-contenedor sg-datos">
          <script type="application/ld+json">{escaparJsonLd(datosJson)}</script>
          <h1>{t("pantallas_indice_titulo")}</h1>
          <p className="calc-bajada">{t("pantallas_indice_bajada")}</p>
          <p className="calc-aviso-datos">{avisoDatos}</p>
          {!datos && <p className="calc-nota">{t("pantallas_indice_sin_conexion")}</p>}
          {datos && (
            <section className="banda" aria-label={t("pantallas_indice_titulo")}>
              <div className="banda-grid">
                <div>
                  <b className="cifra">{datos.pantallas.filter((item) => item.disponible).length}</b>
                  <span>{t("pantallas_banda_disponibles")}</span>
                </div>
                <div>
                  <b className="cifra">{datos.pantallas.length}</b>
                  <span>{t("pantallas_banda_total")}</span>
                </div>
                <div>
                  <b className="cifra">{FAMILIAS.length}</b>
                  <span>{t("pantallas_banda_familias")}</span>
                </div>
              </div>
            </section>
          )}
          {FAMILIAS.map((familia) => (
            <section key={familia.clave} className="calc-relacionadas" aria-labelledby={`fam-${familia.clave}`}>
              <h2 id={`fam-${familia.clave}`}>{t(familia.claveTitulo)}</h2>
              <div className="calc-grid-tarjetas">
                {PANTALLAS.filter((p) => p.familia === familia.clave).map((p) => {
                  const item = datos?.pantallas.find((x) => x.clave === p.slug);
                  const disponible = item?.disponible ?? p.disponible;
                  return (
                    <Link key={p.slug} className={`calc-tarjeta${disponible ? "" : " pant-pendiente"}`}
                      href={`/screener/${p.slug}`}>
                      <div className="pant-tarjeta-cab">
                        <IconoFamilia familia={p.familia} />
                        <h3>{t(claveTexto(p.id, "titulo"))}</h3>
                      </div>
                      <p>{t(claveTexto(p.id, "descripcion"))}</p>
                      {!disponible ? <span className="pant-estado">{t("pantallas_pendiente")}</span> : null}
                      <span className="calc-enlace-texto">{t("pantallas_ver_pantalla")}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="calc-nota">{t("pantallas_aviso_legal")}</p>
        </div>
      </main>
    </div>
  );
}
