import Link from "@/components/Enlace";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { leerCiclo, leerMercado } from "@/lib/aprender";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { escaparJsonLd } from "@/lib/blog/publico";
import { enlacesFirma } from "@/components/FirmaAutor";
import { AUTOR_PUBLICO, PERFILES_PUBLICOS, URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { CabeceraPagina } from "../../_ui/CabeceraPagina";
import { Contacto } from "../../legal/datos";
import { GUIAS, GUIAS_GENERALES, guiasVisibles, todasLasGuias } from "../guias";
import { Chevron, CuerpoGuia } from "../_ui/Guias";
import "../../liga/ranking.css";
import "../../_ui/grupos.css";
import "../../_ui/paginas.css";

type Props = { params: Promise<{ guia: string }> };

export async function generateMetadata({ params }: Props) {
  const { guia } = await params;
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  const g = todasLasGuias().find(g => g.slug === guia);
  if (!g) notFound();
  return metadataCompartir({ titulo: `${t(`learn_${g.clave}_t`)} · Vennett`, descripcion: t(`learn_${g.clave}_desc`), idioma, ruta: `/aprender/${g.slug}` });
}

export default async function PaginaGuia({ params }: Props) {
  const { guia } = await params;
  const general = GUIAS_GENERALES.find(g => g.slug === guia);
  const candidata = general ?? GUIAS.find(g => g.slug === guia);
  if (!candidata) notFound();
  const [ciclo, mercado, t, locale] = await Promise.all([
    general ? null : leerCiclo(), candidata.clave === "g2" ? leerMercado() : Promise.resolve(null), getTranslations(), getLocale(),
  ]);
  // Las guías generales no forman parte de la secuencia: no tienen índice ni «siguiente».
  const visibles = guiasVisibles();
  const indice = visibles.findIndex(g => g.slug === guia);
  const g = candidata;
  const siguiente = indice >= 0 ? visibles[indice + 1] : undefined;
  const idioma = normalizeLocale(locale) ?? "es";
  const prefijo = idioma === "en" ? "/en" : "";
  const urlGuia = urlsDeIdiomas(URL_PUBLICA, `/aprender/${g.slug}`)[idioma];
  const datos = [
    {
      "@context": "https://schema.org", "@type": "Article",
      headline: t(`learn_${g.clave}_t`), description: t(`learn_${g.clave}_lead`),
      inLanguage: locale, mainEntityOfPage: urlGuia,
      author: { "@type": "Person", name: AUTOR_PUBLICO, url: `${URL_PUBLICA}${prefijo}/quienes-somos`, sameAs: PERFILES_PUBLICOS },
      publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA, logo: { "@type": "ImageObject", url: `${URL_PUBLICA}/icon-512.png` } },
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${prefijo || "/"}` },
        { "@type": "ListItem", position: 2, name: t("learn_title"), item: `${URL_PUBLICA}${prefijo}/aprender` },
        { "@type": "ListItem", position: 3, name: t(`learn_${g.clave}_t`), item: urlGuia },
      ],
    },
  ];
  return <main className="scroll lv-pagina pg-pagina">
    <CabeceraPagina titulo={general ? t("learn_title") : t("learn_guia_n", { n: indice + 1, total: visibles.length })} />
    <div className={general ? "pg" : "pg con-indice"}>
      {!general && <nav className="pg-indice" aria-label={t("learn_guias_titulo")}>
        {visibles.map((x, j) => <Link key={x.slug} href={`/aprender/${x.slug}`} aria-current={j === indice ? "page" : undefined}><span>{j + 1}</span>{t(`learn_${x.clave}_t`)}</Link>)}
      </nav>}
      <script type="application/ld+json">{escaparJsonLd(datos)}</script>
      <p className="pg-de">{t("learn_minutos", { n: g.minutos })}</p>
      <h1>{t(`learn_${g.clave}_t`)}</h1>
      <p className="pg-lead">{t(`learn_${g.clave}_lead`)}</p>
      <CuerpoGuia clave={g.clave} ciclo={ciclo} mercado={mercado} t={t} locale={locale} />
      <p className="pg-firma">{t.rich("firma_articulo", { autor: AUTOR_PUBLICO, ...enlacesFirma(normalizeLocale(locale) ?? "es") })}</p>
      {general && <>
        <p className="cu-cab">{t("learn_gen_leer_mas")}</p>
        <ul className="cu-grupo">{GUIAS_GENERALES.filter(x => x.slug !== guia).map(x => <li key={x.slug}>
          <Link className="cu-celda alta" href={`/aprender/${x.slug}`}><span className="t"><b>{t(`learn_${x.clave}_t`)}</b></span><span /><Chevron /></Link>
        </li>)}</ul>
      </>}
      <ul className="cu-grupo"><li>
        {general
          ? <Link className="cu-celda alta" href="/aprender"><span className="t"><b>{t("learn_gen_volver")}</b></span><span /><Chevron /></Link>
          : siguiente
            ? <Link className="cu-celda alta" href={`/aprender/${siguiente.slug}`}><span className="t"><small>{t("learn_siguiente")}</small><b>{t(`learn_${siguiente.clave}_t`)}</b></span><span /><Chevron /></Link>
            : <Link className="cu-celda alta" href="/crear"><span className="t"><small>{t("learn_fin_t")}</small><b>{t("learn_fin_accion")}</b></span><span /><Chevron /></Link>}
      </li></ul>
      <p className="cu-pie">{t.rich("learn_ayuda", { correo: () => <Contacto uso="general" /> })}</p>
    </div>
  </main>;
}
