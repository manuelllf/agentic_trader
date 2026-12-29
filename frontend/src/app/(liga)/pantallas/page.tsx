import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir, tituloSeo } from "@/lib/sitio";
import { FAMILIAS, ORDEN_INDICE, PANTALLAS, claveReglaCorta, claveTexto, type PantallaCatalogo } from "./catalogo";
import { leerIndicePantallas } from "./datos";
import { formatearFecha, formatearMesAnio, formatearNumero } from "./_ui/formato";
import { IndiceCliente } from "./_ui/IndiceCliente";
import type { ItemDirectorio } from "./_ui/DirectorioFila";

export async function generateMetadata() {
  const [t, idioma, datos] = await Promise.all([
    getTranslations(), getLocale(), leerIndicePantallas(),
  ]);
  const loc = normalizeLocale(idioma) ?? "es";
  const iso = datos?.ultimo_escaneo ?? null;
  const mesAnio = iso ? formatearMesAnio(iso, loc) : null;
  return metadataCompartir({
    titulo: tituloSeo(t("pantallas_indice_meta_titulo", { mes: loc === "en" && mesAnio ? `, ${mesAnio}` : "" })),
    descripcion: t("pantallas_indice_meta_descripcion", { fecha: mesAnio ? ` (${mesAnio})` : "" }),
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
      description: t("pantallas_indice_meta_descripcion", { fecha: datos?.ultimo_escaneo ? ` (${formatearMesAnio(datos.ultimo_escaneo, idioma)})` : "" }),
      inLanguage: idioma,
      ...(datos?.ultimo_escaneo ? { dateModified: datos.ultimo_escaneo } : {}),
      itemListElement: disponibles.map((p, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: t(claveTexto(p.id, "titulo")),
        url: urlsDeIdiomas(URL_PUBLICA, `/screener/${p.slug}`)[idioma],
      })),
    },
  ];

  const items: ItemDirectorio[] = ORDEN_INDICE.map((id) => {
    const p: PantallaCatalogo = PANTALLAS.find((x) => x.id === id)!;
    const api = datos?.pantallas.find((x) => x.clave === p.slug);
    const familia = FAMILIAS.find((f) => f.clave === p.familia)!;
    const titulo = t(claveTexto(p.id, "titulo"));
    const reglaCorta = t(claveReglaCorta(p.id));
    const regla = api ? (idioma === "en" ? api.regla_en : api.regla_es) : "";
    const buscar = `${titulo} ${reglaCorta} ${regla} ${t(familia.claveTitulo)}`;
    return {
      id: p.id,
      slug: p.slug,
      familia: p.familia,
      disponible: api?.disponible ?? p.disponible,
      resumen: api?.resumen ?? null,
      primera: api?.primera_fila ?? null,
      segunda: api?.segunda_fila ?? null,
      buscar,
    };
  });
  const totalPuntuadas = items.find((x) => x.resumen)?.resumen?.total_puntuadas ?? null;
  const fechaIso = datos?.ultimo_escaneo ?? null;
  const lead = totalPuntuadas !== null
    ? t.rich("pantallas_indice_lead", {
      n: String(PANTALLAS.length),
      total: formatearNumero(totalPuntuadas, idioma, 0),
      b: (chunks) => <b>{chunks}</b>,
    })
    : t("pantallas_indice_lead_sin_datos");
  const metaLine = fechaIso
    ? t("pantallas_indice_meta_line", { fecha: formatearFecha(fechaIso, idioma) })
    : t("pantallas_indice_aviso_sin_datos");

  return (
    <div className="bloque-pub pant-pagina">
      <main className="calc-pagina sg-main">
        <div className="sg-wrap">
          <script type="application/ld+json">{escaparJsonLd(datosJson)}</script>
          <nav className="calc-migas" aria-label={t("pantallas_migas_aria")}>
            <Link prefetch={false} href="/">{t("pantallas_migas_inicio")}</Link>
            <span aria-hidden="true">{"/"}</span>
            <span>{t("pantallas_indice_titulo")}</span>
          </nav>
          <h1 className="sg-h1">{t("pantallas_indice_titulo")}</h1>
          <p className="sg-lead">{lead}</p>
          <p className="sg-meta-line">{metaLine}</p>
          {!datos && <p className="calc-nota">{t("pantallas_indice_sin_conexion")}</p>}
          <IndiceCliente items={items} />
          <section className="sg-guia" aria-labelledby="sg-como-tit">
            <h2 className="sg-h2" id="sg-como-tit">{t("pantallas_como_titulo")}</h2>
            <dl className="sg-guia-dl">
              <div>
                <dt>{t("pantalla_como_per_titulo")}</dt>
                <dd>{t("pantalla_como_per_texto")}</dd>
              </div>
              <div>
                <dt>{t("pantalla_como_nota_titulo")}</dt>
                <dd>{t("pantalla_como_nota_texto")}</dd>
              </div>
            </dl>
            <Link prefetch={false} className="sg-guia-link" href="/aprender">{t("pantalla_como_enlace")}</Link>
          </section>
          <div className="sg-indice-cta">
            <div>
              <p>{t("pantalla_indice_cta_titulo")}<span>{t("pantalla_indice_cta_texto")}</span></p>
            </div>
            <Link prefetch={false} className="btn pri sg-cta-btn" href="/registrar?next=/crear">
              {t("pantalla_cta_estrategia")}
            </Link>
          </div>
          <p className="sg-legal">{t("pantallas_aviso_legal")}</p>
        </div>
      </main>
    </div>
  );
}
