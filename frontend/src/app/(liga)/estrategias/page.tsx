import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { CASA } from "../_ui/casa";
import { Escudo, escudoCasa } from "../_ui/Escudo";
import { Chevron } from "../aprender/_ui/Guias";
import { GUIAS_GENERALES } from "../aprender/guias";
import { ESTRATEGIAS_CASA } from "./casas";
import { ESTILOS, slugDeEstilo } from "./estilos";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "../_ui/paginas.css";
import "./estrategias.css";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: t("estr_hub_titulo"), descripcion: t("estr_hub_descripcion"), idioma, ruta: "/estrategias" });
}

export default async function Estrategias() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const datos = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: urlsDeIdiomas(URL_PUBLICA, "/")[idioma] },
        { "@type": "ListItem", position: 2, name: t("estr_cabecera"), item: urlsDeIdiomas(URL_PUBLICA, "/estrategias")[idioma] },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "ItemList",
      name: t("estr_hub_h1"), inLanguage: idioma,
      itemListElement: [
        ...ESTRATEGIAS_CASA.map(e => ({ nombre: CASA[e.clave].nombre, url: urlsDeIdiomas(URL_PUBLICA, `/estrategias/${e.slug}`)[idioma] })),
        ...ESTILOS.map(e => ({ nombre: t(`builder_style_${e.clave}_titulo`), url: urlsDeIdiomas(URL_PUBLICA, `/estrategias/${slugDeEstilo(e.clave)}`)[idioma] })),
      ].map((e, i) => ({ "@type": "ListItem", position: i + 1, name: e.nombre, url: e.url })),
    },
  ];
  return (
    <main className="scroll lv-pagina pg-pagina est-pagina est-indice">
      <div className="pg">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <h1>{t("estr_hub_h1")}</h1>
        <p className="pg-lead">{t("estr_hub_lead")}</p>

        <h2 className="pg-sec">{t("estr_hub_grupo_casa")}</h2>
        <ul className="cu-grupo est-casas">
          {ESTRATEGIAS_CASA.map(e => (
            <li key={e.slug}>
              <Link prefetch={false} className="cu-celda alta" href={`/estrategias/${e.slug}`}>
                <span className="t est-casa-cuerpo">
                  <Escudo valor={escudoCasa(e.clave)} casa={e.clave} etiqueta={t("portada_escudo_casa", { nombre: CASA[e.clave].nombre })} tamano={34} />
                  <span><b>{CASA[e.clave].nombre}</b><small>{t(`estr_hub_${e.clave}`)}</small></span>
                </span>
                <span className="est-ver-reglas">{t("estr_estilo_ver_reglas")}</span>
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>

        <h2 className="pg-sec">{t("estr_hub_grupo_estilos")}</h2>
        <ul className="cu-grupo est-estilos">
          {ESTILOS.map(e => (
            <li key={e.clave}>
              <Link prefetch={false} className="cu-celda alta" href={`/estrategias/${slugDeEstilo(e.clave)}`}>
                <span className="t"><b>{t(`builder_style_${e.clave}_titulo`)}</b><small>{t(`builder_style_${e.clave}_descripcion`)}</small></span>
                <span className="est-ver-reglas">{t("estr_estilo_ver_reglas")}</span>
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>

        <p className="cu-cab">{t("estr_otras_guias")}</p>
        <ul className="cu-grupo est-guias">
          {GUIAS_GENERALES.map(g => (
            <li key={g.slug}>
              <Link prefetch={false} className="cu-celda" href={`/aprender/${g.slug}`}><span>{t(`learn_${g.clave}_t`)}</span><span /><Chevron /></Link>
            </li>
          ))}
        </ul>
        <p className="pg-pie">{t("estr_pie")}</p>
      </div>
    </main>
  );
}
