import Link from "@/components/Enlace";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { leerCiclo, leerMercado } from "@/lib/aprender";
import { activosDisponibles } from "@/lib/liga/activos";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { enlacesFirma } from "@/components/FirmaAutor";
import { AUTOR_PUBLICO, PERFILES_PUBLICOS, URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { Contacto } from "../../legal/datos";
import { GUIAS, GUIAS_GENERALES, SCREENER_GUIA, guiasVisibles, todasLasGuias } from "../guias";
import { PANTALLAS, claveCorto } from "../../pantallas/catalogo";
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
  return metadataCompartir({ titulo: `${t(`learn_${g.clave}_t`)} · Vennett`, descripcion: t(`learn_${g.clave}_desc`), idioma, ruta: `/aprender/${g.slug}`, markdown: true });
}

export default async function PaginaGuia({ params }: Props) {
  const { guia } = await params;
  const general = GUIAS_GENERALES.find(g => g.slug === guia);
  const candidata = general ?? GUIAS.find(g => g.slug === guia);
  if (!candidata) notFound();
  const [ciclo, mercado, conActivos, t, locale] = await Promise.all([
    general ? null : leerCiclo(),
    candidata.clave === "g2" ? leerMercado() : Promise.resolve(null),
    candidata.clave === "g8" ? activosDisponibles() : Promise.resolve(false),
    getTranslations(),
    getLocale(),
  ]);
  // Las guías generales no forman parte de la secuencia: no tienen índice ni «siguiente».
  const visibles = guiasVisibles();
  const indice = visibles.findIndex(g => g.slug === guia);
  const g = candidata;
  const siguiente = indice >= 0 ? visibles[indice + 1] : undefined;
  const idioma = normalizeLocale(locale) ?? "es";
  const urlGuia = urlsDeIdiomas(URL_PUBLICA, `/aprender/${g.slug}`)[idioma];
  const datos = [
    {
      "@context": "https://schema.org", "@type": "Article",
      headline: t(`learn_${g.clave}_t`), description: t(`learn_${g.clave}_lead`),
      inLanguage: locale, mainEntityOfPage: urlGuia,
      author: { "@type": "Person", name: AUTOR_PUBLICO, url: urlsDeIdiomas(URL_PUBLICA, "/quienes-somos")[idioma], sameAs: PERFILES_PUBLICOS },
      publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA, logo: { "@type": "ImageObject", url: `${URL_PUBLICA}/icon-512.png` } },
    },
    migasJsonLd(idioma, [
      { nombre: t("learn_title"), ruta: "/aprender" },
      { nombre: t(`learn_${g.clave}_t`), ruta: `/aprender/${g.slug}` },
    ]),
  ];
  return <main className="scroll lv-pagina pg-pagina">
    <div className={general ? "pg" : "pg con-indice"}>
      {!general && <nav className="pg-indice" aria-label={t("learn_guias_titulo")}>
        {visibles.map((x, j) => <Link key={x.slug} prefetch={false} href={`/aprender/${x.slug}`} aria-current={j === indice ? "page" : undefined}><span>{j + 1}</span>{t(`learn_${x.clave}_t`)}</Link>)}
      </nav>}
      <JsonLd datos={datos} />
      <p className="pg-de">{t("learn_minutos", { n: g.minutos })}</p>
      <h1>{t(`learn_${g.clave}_t`)}</h1>
      <p className="pg-lead">{t(`learn_${g.clave}_lead`)}</p>
      <CuerpoGuia clave={g.clave} ciclo={ciclo} mercado={mercado} t={t} locale={locale} conActivos={conActivos} />
      {(SCREENER_GUIA[g.clave]?.length ?? 0) > 0 && <>
        <h2 className="pg-sec">{t("learn_screener_titulo")}</h2>
        <ul className="cu-grupo">{(SCREENER_GUIA[g.clave] ?? []).map(id => PANTALLAS.find(p => p.id === id)).filter(Boolean).map(p => <li key={p!.id}>
          <Link prefetch={false} className="cu-celda alta" href={`/screener/${p!.slug}`}><span className="t"><b>{t(claveCorto(p!.id))}</b></span><span /><Chevron /></Link>
        </li>)}</ul>
      </>}
      <p className="pg-firma">{t.rich("firma_articulo", { autor: AUTOR_PUBLICO, ...enlacesFirma(normalizeLocale(locale) ?? "es") })}</p>
      {general && <>
        <p className="cu-cab">{t("learn_gen_leer_mas")}</p>
        <ul className="cu-grupo">{GUIAS_GENERALES.filter(x => x.slug !== guia).map(x => <li key={x.slug}>
          <Link prefetch={false} className="cu-celda alta" href={`/aprender/${x.slug}`}><span className="t"><b>{t(`learn_${x.clave}_t`)}</b></span><span /><Chevron /></Link>
        </li>)}</ul>
      </>}
      <ul className="cu-grupo"><li>
        {general
          ? <Link prefetch={false} className="cu-celda alta" href="/aprender"><span className="t"><b>{t("learn_gen_volver")}</b></span><span /><Chevron /></Link>
          : siguiente
            ? <Link prefetch={false} className="cu-celda alta" href={`/aprender/${siguiente.slug}`}><span className="t"><small>{t("learn_siguiente")}</small><b>{t(`learn_${siguiente.clave}_t`)}</b></span><span /><Chevron /></Link>
            : <Link prefetch={false} className="cu-celda alta" href="/crear"><span className="t"><small>{t("learn_fin_t")}</small><b>{t("learn_fin_accion")}</b></span><span /><Chevron /></Link>}
      </li></ul>
      <p className="cu-pie">{t.rich("learn_ayuda", { correo: () => <Contacto uso="general" /> })}</p>
    </div>
  </main>;
}
