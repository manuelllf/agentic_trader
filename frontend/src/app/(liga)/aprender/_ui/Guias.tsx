import Link from "@/components/Enlace";
import type { getTranslations } from "next-intl/server";
import type { CicloAprender, MercadoAprender } from "@/lib/aprender";
import { Escudo, escudoCasa } from "../../_ui/Escudo";
import { CALCULADORA_GUIA, GUIAS_GENERALES, GUIA_RELACIONADA, SECCIONES_GUIA, type Guia } from "../guias";
import { DeslizadorRoe } from "./DeslizadorRoe";
import { RelojCierre } from "./RelojCierre";

type Traducciones = Awaited<ReturnType<typeof getTranslations>>;

export function Chevron() {
  return <svg className="chev" viewBox="0 0 8 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d="m1 1 6 6-6 6" /></svg>;
}

function Seccion({ t, titulo, texto }: { t: Traducciones; titulo: string; texto: string }) {
  return <><h2 className="pg-sec">{t(titulo)}</h2><p className="pg-txt">{t(texto)}</p></>;
}

export function CuerpoGuia({ clave, ciclo, mercado, t, locale, conActivos = true }: {
  clave: Guia["clave"]; ciclo: CicloAprender | null; mercado: MercadoAprender | null;
  t: Traducciones; locale: string; conActivos?: boolean;
}) {
  if (clave === "g1") return <>
    <h2 className="pg-sec">{t("learn_g1_ano_t")}</h2><p className="pg-txt">{t.rich("learn_g1_ano_d", { b: c => <b>{c}</b> })}</p>
    <Seccion t={t} titulo="learn_g1_indice_t" texto="learn_g1_indice_d" />
    <h2 className="pg-sec">{t("learn_g1_casa_t")}</h2>
    <ul className="cu-grupo casas">
      {(["alpha", "omega", "lambda"] as const).map(c => <li key={c}><div className="cu-celda casa alta">
        <Escudo valor={escudoCasa(c)} casa={c} baldosa tamano={32} etiqueta={t("strategies_showcase_house_crest", { name: t(`learn_g1_${c}_t`) })} />
        <span className="t"><b>{t(`learn_g1_${c}_t`)}</b><small>{t(`learn_g1_${c}_d`)}</small></span>
      </div></li>)}
    </ul>
    <p className="cu-pie">{t("learn_g1_casa_nota")}</p>
  </>;
  if (clave === "g2") return <>
    <ul className="cu-grupo numerado">{(["idea", "reglas", "criterios", "cartera", "revisar"] as const).map((p, i) => <li key={p}>
      <div className="pg-paso"><span className="n">{i + 1}</span><b>{t(`learn_g2_${p}_t`)}</b><p>{t(`learn_g2_${p}_d`)}</p></div>
    </li>)}</ul>
    {/* Sin empresas en la foto, el recuento diría «0 de 0»: mejor no enseñarlo. */}
    {mercado && mercado.total > 0 && <><h2 className="pg-sec">{t("learn_g2_prueba_t")}</h2><DeslizadorRoe mercado={mercado} /></>}
  </>;
  if (clave === "g3") return <>
    {ciclo && <RelojCierre ciclo={ciclo} />}
    <Seccion t={t} titulo="learn_g3_porque_t" texto="learn_g3_porque_d" />
  </>;
  if (clave === "g4") {
    const banda = ciclo ? new Intl.NumberFormat(locale).format(Number(ciclo.puntos.banda)) : "";
    return <>
      <Seccion t={t} titulo="learn_g4_rent_t" texto="learn_g4_rent_d" />
      {ciclo && <>
        <h2 className="pg-sec">{t("learn_g4_puntos_t")}</h2><p className="pg-txt">{t("learn_g4_puntos_intro")}</p>
        <div className="pg-puntos" aria-hidden="true"><span className="p0">{ciclo.puntos.pierde}</span><span className="p1">{ciclo.puntos.empata}</span><span className="p3">{ciclo.puntos.gana}</span></div>
        <div className="pg-puntos-eje"><span>{t("learn_g4_peor")}</span><span><i>{t("learn_g4_menos", { banda })}</i><i>{t("learn_g4_mas", { banda })}</i></span><span>{t("learn_g4_mejor")}</span></div>
        <p className="pg-txt">{t.rich("learn_g4_puntos_d", { banda, gana: ciclo.puntos.gana, empata: ciclo.puntos.empata, pierde: ciclo.puntos.pierde, b: c => <b>{c}</b> })}</p>
      </>}
      <Seccion t={t} titulo="learn_g4_jornadas_t" texto="learn_g4_jornadas_d" />
      <p className="cu-pie">{t("learn_g4_provisional")}</p>
      <ul className="cu-grupo"><li><Link className="cu-celda" href="/liga"><span>{t("learn_ir_clasificacion").replace(/\s*›$/, "")}</span><span /><Chevron /></Link></li></ul>
    </>;
  }
  const secciones = SECCIONES_GUIA[clave];
  if (secciones) {
    const calc = CALCULADORA_GUIA[clave];
    const hermana = GUIAS_GENERALES.find(g => g.clave === GUIA_RELACIONADA[clave]);
    return <>
      {Array.from({ length: secciones }, (_, i) => i + 1).map(i => <Seccion key={i} t={t} titulo={`learn_${clave}_s${i}_t`} texto={`learn_${clave}_s${i}_d`} />)}
      {hermana && <ul className="cu-grupo"><li>
        <Link className="cu-celda alta" href={`/aprender/${hermana.slug}`}>
          <span className="t"><b>{t(`learn_${hermana.clave}_t`)}</b><small>{t(`learn_${clave}_rel_d`)}</small></span>
          <span />
          <Chevron />
        </Link>
      </li></ul>}
      {calc && (calc !== "activos" || conActivos) && <ul className="cu-grupo"><li>
        <Link className="cu-celda alta" href={`/calculadoras/${calc}`}>
          <span className="t"><b>{t(`learn_${clave}_calc_t`)}</b><small>{t(`learn_${clave}_calc_d`)}</small></span>
          <span />
          <Chevron />
        </Link>
      </li></ul>}
    </>;
  }
  if (clave === "g6") return <>
    <h2 className="pg-sec">{t("learn_g6_que_t")}</h2>
    <p className="pg-txt">{t("learn_g6_que_d1")}</p>
    <p className="pg-txt">{t("learn_g6_que_d2")}</p>
    <p className="pg-txt">{t("learn_g6_que_d3")}</p>
    <Seccion t={t} titulo="learn_g6_donde_t" texto="learn_g6_donde_d" />
    <h2 className="pg-sec">{t("learn_g6_mirar_t")}</h2>
    <p className="pg-txt">{t("learn_g6_mirar_d")}</p>
    <ul className="cu-grupo numerado">{[1, 2, 3, 4, 5].map(i => <li key={i}>
      <div className="pg-paso"><span className="n">{i}</span><b>{t(`learn_g6_m${i}_t`)}</b><p>{t(`learn_g6_m${i}_d`)}</p></div>
    </li>)}</ul>
    <Seccion t={t} titulo="learn_g6_no_t" texto="learn_g6_no_d" />
    <h2 className="pg-sec">{t("learn_g6_ej_t")}</h2>
    <p className="pg-txt">{t("learn_g6_ej_d1")}</p>
    <p className="pg-txt">{t("learn_g6_ej_d2")}</p>
    <h2 className="pg-sec">{t("learn_g6_prac_t")}</h2>
    <p className="pg-txt">{t.rich("learn_g6_prac_d", { articulo: c => <Link href={locale === "en" ? "/en/blog/nvda-10q-retraso" : "/blog/nvda-10q-retraso"}>{c}</Link> })}</p>
    <p className="cu-pie">{t("learn_g6_aviso")}</p>
    <h2 className="pg-sec">{t("learn_g6_fuentes_t")}</h2>
    <ul className="cu-grupo">{FUENTES_10Q.map(f => <li key={f.url}><a className="cu-celda alta" href={f.url} target="_blank" rel="noopener noreferrer">
      <span className="t"><b>{t(f.clave)}</b></span><span />
    </a></li>)}</ul>
  </>;
  return null;
}

// Fuentes de la guía del 10-Q, en el mismo orden que sus textos. Comprobadas el 9-dic-2026.
const FUENTES_10Q = [
  { clave: "learn_g6_f1", url: "https://www.sec.gov/divisions/corpfin/forms/10q.htm" },
  { clave: "learn_g6_f2", url: "https://www.investor.gov/introduction-investing/investing-basics/glossary/form-10-q" },
  { clave: "learn_g6_f3", url: "https://www.sec.gov/about/reports-publications/beginners-guide-financial-statements" },
  { clave: "learn_g6_f4", url: "https://www.sec.gov/edgar/search/" },
  { clave: "learn_g6_f5", url: "https://investor.nvidia.com" },
] as const;
