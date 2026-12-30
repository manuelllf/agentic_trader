import Link from "@/components/Enlace";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { leerCiclo } from "@/lib/aprender";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { activosDisponibles } from "@/lib/liga/activos";
import { metadataCompartir } from "@/lib/sitio";
import { GUIAS_GENERALES, guiasVisibles } from "./guias";
import { Hora } from "./_ui/Hora";
import { Chevron } from "./_ui/Guias";
import { PrimerosPasos } from "./_ui/PrimerosPasos";
import "../liga/ranking.css";
import "../_ui/grupos.css";
import "../_ui/paginas.css";
import "./aprender.css";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({ titulo: `${t("learn_title")} · Vennett`, descripcion: t("learn_meta_descripcion"), idioma, ruta: "/aprender" });
}

export default async function Aprender() {
  const [t, idioma, ciclo, conActivos] = await Promise.all([getTranslations(), getLocale(), leerCiclo(), activosDisponibles()]);
  const locale = normalizeLocale(idioma) ?? "es";
  const guias = guiasVisibles();
  const migas = migasJsonLd(locale, [{ nombre: t("learn_title"), ruta: "/aprender" }]);
  return <main className="scroll lv-pagina pg-pagina pg-aprender">
    <div className="pg">
      <JsonLd datos={migas} />
      <h1>{t("learn_heading")}</h1>
      <p className="pg-lead">{t.rich("learn_lead", { link: c => <Link prefetch={false} href="/como-funciona">{c}</Link> })}</p>
      <PrimerosPasos ciclo={ciclo} />
      <p className="cu-cab">{t("learn_guias_titulo")}</p>
      <ul className="cu-grupo numerado ap-guias">{guias.map((g, i) => <li key={g.slug}>
        <Link prefetch={false} className="cu-celda con-n alta" href={`/aprender/${g.slug}`}>
          <span className="n">{i + 1}</span>
          <span className="t"><b>{t(`learn_${g.clave}_t`)}</b><small>{t(`learn_${g.clave}_desc`)}</small></span>
          <span className="valor">{t("learn_minutos", { n: g.minutos })}</span>
          <Chevron />
        </Link>
      </li>)}</ul>
      <p className="cu-cab">{t("learn_generales_titulo")}</p>
      <ul className="cu-grupo ap-mas-guias">{GUIAS_GENERALES.map(g => <li key={g.slug}>
        <Link prefetch={false} className="cu-celda alta" href={`/aprender/${g.slug}`}>
          <span className="t"><b>{t(`learn_${g.clave}_t`)}</b><small>{t(`learn_${g.clave}_desc`)}</small></span>
          <span className="valor">{t("learn_minutos", { n: g.minutos })}</span>
          <Chevron />
        </Link>
      </li>)}</ul>
      <div className="ap-extras">
        <div className="ap-extra">
          <p className="cu-cab">{t("estr_aprender_titulo")}</p>
          <ul className="cu-grupo"><li>
            <Link prefetch={false} className="cu-celda alta" href="/estrategias">
              <span className="t"><b>{t("estr_aprender_nombre")}</b><small>{t("estr_aprender_desc")}</small></span>
              <span />
              <Chevron />
            </Link>
          </li></ul>
        </div>
        <div className="ap-extra">
          <p className="cu-cab">{t("estr_aprender_estilos_titulo")}</p>
          <ul className="cu-grupo"><li>
            <Link prefetch={false} className="cu-celda alta" href="/estrategias">
              <span className="t"><b>{t("estr_aprender_estilos_nombre")}</b><small>{t("estr_aprender_estilos_desc")}</small></span>
              <span />
              <Chevron />
            </Link>
          </li></ul>
        </div>
        <div className="ap-extra">
          <p className="cu-cab">{t("learn_calc_titulo")}</p>
          <ul className="cu-grupo"><li>
            <Link prefetch={false} className="cu-celda alta" href="/calculadoras">
              <span className="t"><b>{t("learn_calc_nombre", { n: conActivos ? 6 : 5 })}</b><small>{t("learn_calc_desc", { activos: conActivos ? "si" : "no" })}</small></span>
              <span />
              <Chevron />
            </Link>
          </li></ul>
        </div>
      </div>
      {ciclo && <ul className="cu-grupo ap-proximo"><li><div className="cu-celda alta">
        <span className="t"><b>{t("learn_proximo")}</b><small><Hora iso={ciclo.corte} plazo formato="dia" /></small></span>
        <span className="valor fuerte"><Hora iso={ciclo.corte} plazo formato="hora" /></span>
      </div></li></ul>}
      <p className="pg-pie">{t("help_disclaimer")}</p>
    </div>
  </main>;
}
