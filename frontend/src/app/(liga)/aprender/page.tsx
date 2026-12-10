import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { leerCiclo } from "@/lib/aprender";
import { escaparJsonLd } from "@/lib/blog/publico";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { CabeceraPagina } from "../_ui/CabeceraPagina";
import { GUIAS_GENERALES, guiasVisibles } from "./guias";
import { Hora } from "./_ui/Hora";
import { Chevron } from "./_ui/Guias";
import { PrimerosPasos } from "./_ui/PrimerosPasos";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "../_ui/paginas.css";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("learn_title")} · Vennett`, descripcion: t("learn_meta_descripcion"), idioma, ruta: "/aprender" });
}

export default async function Aprender() {
  const [t, idioma, ciclo] = await Promise.all([getTranslations(), getLocale(), leerCiclo()]);
  const locale = normalizeLocale(idioma) ?? "es";
  const prefijo = locale === "en" ? "/en" : "";
  const guias = guiasVisibles();
  const migas = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${prefijo || "/"}` },
      { "@type": "ListItem", position: 2, name: t("learn_title"), item: `${URL_PUBLICA}${prefijo}/aprender` },
    ],
  };
  return <main className="scroll lv-pagina pg-pagina">
    <CabeceraPagina titulo={t("learn_title")} />
    <div className="pg">
      <script type="application/ld+json">{escaparJsonLd(migas)}</script>
      <h1>{t("learn_heading")}</h1>
      <p className="pg-lead">{t.rich("learn_lead", { link: c => <Link href="/como-funciona">{c}</Link> })}</p>
      <PrimerosPasos ciclo={ciclo} />
      <p className="cu-cab">{t("learn_guias_titulo")}</p>
      <ul className="cu-grupo numerado">{guias.map((g, i) => <li key={g.slug}>
        <Link className="cu-celda con-n alta" href={`/aprender/${g.slug}`}>
          <span className="n">{i + 1}</span>
          <span className="t"><b>{t(`learn_${g.clave}_t`)}</b><small>{t(`learn_${g.clave}_desc`)}</small></span>
          <span className="valor">{t("learn_minutos", { n: g.minutos })}</span>
          <Chevron />
        </Link>
      </li>)}</ul>
      <p className="cu-cab">{t("learn_generales_titulo")}</p>
      <ul className="cu-grupo">{GUIAS_GENERALES.map(g => <li key={g.slug}>
        <Link className="cu-celda alta" href={`/aprender/${g.slug}`}>
          <span className="t"><b>{t(`learn_${g.clave}_t`)}</b><small>{t(`learn_${g.clave}_desc`)}</small></span>
          <span className="valor">{t("learn_minutos", { n: g.minutos })}</span>
          <Chevron />
        </Link>
      </li>)}</ul>
      <p className="cu-cab">{t("estr_aprender_titulo")}</p>
      <ul className="cu-grupo"><li>
        <Link className="cu-celda alta" href="/estrategias">
          <span className="t"><b>{t("estr_aprender_nombre")}</b><small>{t("estr_aprender_desc")}</small></span>
          <span />
          <Chevron />
        </Link>
      </li></ul>
      <p className="cu-cab">{t("estr_aprender_estilos_titulo")}</p>
      <ul className="cu-grupo"><li>
        <Link className="cu-celda alta" href="/estrategias">
          <span className="t"><b>{t("estr_aprender_estilos_nombre")}</b><small>{t("estr_aprender_estilos_desc")}</small></span>
          <span />
          <Chevron />
        </Link>
      </li></ul>
      {ciclo && <ul className="cu-grupo"><li><div className="cu-celda alta">
        <span className="t"><b>{t("learn_proximo")}</b><small><Hora iso={ciclo.corte} formato="dia" /></small></span>
        <span className="valor fuerte"><Hora iso={ciclo.corte} formato="hora" /></span>
      </div></li></ul>}
      <p className="pg-pie">{t("help_disclaimer")}</p>
    </div>
  </main>;
}
