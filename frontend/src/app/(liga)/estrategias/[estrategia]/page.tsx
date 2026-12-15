import Link from "@/components/Enlace";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { CASA } from "../../_ui/casa";
import { Escudo, escudoCasa } from "../../_ui/Escudo";
import { Chevron } from "../../aprender/_ui/Guias";
import { GUIAS_GENERALES } from "../../aprender/guias";
import { CuerpoEstrategia } from "../Cuerpos";
import { estrategiaPorSlug, otrasEstrategias } from "../casas";
import { EjemploResultado } from "../EjemploResultado";
import { EstiloPagina } from "../EstiloPagina";
import { Migas } from "../Migas";
import { SiguientePaso } from "../SiguientePaso";
import { estiloPorSlug, slugDeEstilo } from "../estilos";
import "../../liga/ranking.css";
import "../../_ui/grupos.css";
import "../../_ui/paginas.css";
import "../../_portada/portada.css";
import "../estrategias.css";

type Props = { params: Promise<{ estrategia: string }> };

export async function generateMetadata({ params }: Props) {
  const { estrategia } = await params;
  const estilo = estiloPorSlug(estrategia);
  if (estilo) {
    const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
    return metadataCompartir({
      titulo: t(`estr_estilo_${estilo.clave}_titulo`), descripcion: t(`estr_estilo_${estilo.clave}_descripcion`),
      idioma, ruta: `/estrategias/${slugDeEstilo(estilo.clave)}`,
    });
  }
  const e = estrategiaPorSlug(estrategia);
  if (!e) notFound();
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t(`estr_${e.clave}_titulo`), descripcion: t(`estr_${e.clave}_descripcion`),
    idioma, ruta: `/estrategias/${e.slug}`,
  });
}

export default async function PaginaEstrategia({ params }: Props) {
  const { estrategia } = await params;
  const estilo = estiloPorSlug(estrategia);
  if (estilo) return <MensajesCliente ambito="estilo"><EstiloPagina estilo={estilo} /></MensajesCliente>;
  const e = estrategiaPorSlug(estrategia);
  if (!e) notFound();
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const prefijo = idioma === "en" ? "/en" : "";
  const url = `${URL_PUBLICA}${prefijo}/estrategias/${e.slug}`;
  const nombre = CASA[e.clave].nombre;
  const datos = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${prefijo || "/"}` },
        { "@type": "ListItem", position: 2, name: t("estr_cabecera"), item: `${URL_PUBLICA}${prefijo}/estrategias` },
        { "@type": "ListItem", position: 3, name: nombre, item: url },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "WebPage",
      name: t(`estr_${e.clave}_h1`), description: t(`estr_${e.clave}_descripcion`),
      url, inLanguage: idioma, isPartOf: { "@type": "WebSite", name: "Vennett", url: URL_PUBLICA },
    },
  ];
  return (
    <div className="bloque-pub">
    <main className="scroll lv-pagina pg-pagina">
      <div className="pg">
        <script type="application/ld+json">{escaparJsonLd(datos)}</script>
        <Migas t={t} actual={t("estr_migas_casa")} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 16 }}>
          <Escudo valor={escudoCasa(e.clave)} casa={e.clave} etiqueta={t("portada_escudo_casa", { nombre })} tamano={34} />
          <p className="pg-de" style={{ margin: 0 }}>{t("estr_casa")} · {t("estr_minutos", { n: e.minutos })}</p>
        </div>
        <h1>{t(`estr_${e.clave}_h1`)}</h1>
        <p className="pg-lead">{t(`estr_${e.clave}_lead`)}</p>
        {e.clave === "alpha" && <EjemploResultado clave="alpha" t={t} idioma={idioma} />}
        <CuerpoEstrategia clave={e.clave} t={t} />
        <SiguientePaso t={t} />
        <p className="cu-cab">{t("estr_lee_tambien")}</p>
        <ul className="cu-grupo">
          {otrasEstrategias(e.slug).map(o => (
            <li key={o.slug}>
              <Link className="cu-celda alta" href={`/estrategias/${o.slug}`}>
                <span className="t"><b>{CASA[o.clave].nombre}</b><small>{t(`estr_hub_${o.clave}`)}</small></span>
                <span />
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>
        <p className="cu-cab">{t("estr_otras_guias")}</p>
        <ul className="cu-grupo">
          {GUIAS_GENERALES.map(g => (
            <li key={g.slug}>
              <Link className="cu-celda" href={`/aprender/${g.slug}`}><span>{t(`learn_${g.clave}_t`)}</span><span /><Chevron /></Link>
            </li>
          ))}
        </ul>
        <p className="pg-pie">{t("estr_pie")}</p>
      </div>
    </main>
    </div>
  );
}
