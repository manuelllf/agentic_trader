"use client";

// Fila del directorio de listas: la misma en el índice y en las relacionadas del detalle.
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { FamiliaPantalla, PantallaId } from "../catalogo";
import type { FilaPantalla, ResumenPantalla } from "../datos";
import {
  clampPct, formatearDelta, formatearNumero, formatearPerTxt, metricaNumero, nombreVisible,
} from "./formato";

export interface ItemDirectorio {
  id: PantallaId;
  slug: string;
  familia: FamiliaPantalla;
  disponible: boolean;
  resumen: ResumenPantalla | null;
  primera: FilaPantalla | null;
  segunda: FilaPantalla | null;
  buscar: string;
}

export function DirectorioFila({ item }: { item: ItemDirectorio }) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sinDato = t("pantalla_sin_dato");
  const f0 = (v: number) => formatearNumero(v, idioma, 0);
  const f1 = (v: number) => formatearNumero(v, idioma, 1);
  const perTxt = (v: number | null) => formatearPerTxt(v, idioma, 1) ?? sinDato;
  const nombreDe = (f: FilaPantalla) => nombreVisible(f.ticker, f.nombre) ?? f.ticker;
  const resumen = item.resumen;
  const primera = item.primera;

  let mobTop = "";
  let mobSub = "";
  let c1: React.ReactNode = null;
  let c2: React.ReactNode = null;
  let c3: React.ReactNode = null;
  const hayDatos = resumen !== null && primera !== null && item.disponible;

  if (hayDatos) {
    const pasan = resumen.total_pasan;
    const total = resumen.total_puntuadas;
    if (item.familia === "sector") {
      mobTop = t("pantalla_dir_emp", { n: f0(pasan) });
      mobSub = t("pantalla_dir_med", { valor: perTxt(resumen.per_grupo_mediana) });
      c1 = (<><b>{f0(pasan)}</b><small>{t("pantalla_dir_de_total", { total: f0(total) })}</small></>);
      c2 = (<><b>{perTxt(resumen.per_grupo_mediana)}</b>
        <small>{t("pantalla_dir_pasan_med", { valor: perTxt(resumen.per_mediana) })}</small></>);
      c3 = (<><b>{nombreDe(primera)}</b>
        <small>{t("pantalla_dir_per_nota", { per: perTxt(primera.per), nota: f1(primera.nota) })}</small></>);
    } else if (item.familia === "combinada") {
      mobTop = t("pantalla_dir_emp", { n: f0(pasan) });
      mobSub = t("pantalla_dir_per_med", { valor: perTxt(resumen.per_mediana) });
      c1 = (<><b>{f0(pasan)}</b>
        <span className="sg-share" aria-hidden="true">
          <i style={{ width: `${clampPct(pasan, total).toFixed(1)}%` }} />
        </span></>);
      c2 = (<><b>{perTxt(resumen.per_mediana)}</b>
        <small>{t("pantalla_dir_mercado", { valor: perTxt(resumen.per_mercado_mediana) })}</small></>);
      c3 = (<><b>{nombreDe(primera)}</b>
        <small>{t("pantalla_dir_nota_per", { nota: f1(primera.nota), per: perTxt(primera.per) })}</small></>);
    } else if (item.id === "top500" || item.id === "low500") {
      mobTop = `${f1(primera.nota)} / 100`;
      mobSub = t("pantalla_dir_del_sp500", { n: f0(pasan) });
      c1 = (<><b>{f0(pasan)}</b><small>{t("pantalla_dir_componentes")}</small></>);
      c2 = (<><b>{`${f1(primera.nota)} / 100`}</b>
        <small>{t(`pantalla_dir_nota_${item.id === "top500" ? "alta" : "baja"}`)}</small></>);
      c3 = (<><b>{nombreDe(primera)}</b>
        <small>{t("pantalla_dir_per_solo", { per: perTxt(primera.per) })}</small></>);
    } else if (item.id === "subidas" || item.id === "bajadas") {
      const up = item.id === "subidas";
      const deltaTxt = primera.delta !== null ? formatearDelta(primera.delta, idioma) : sinDato;
      mobTop = `${deltaTxt} pts`;
      mobSub = t(`pantalla_dir_${up ? "suben" : "bajan"}`, { n: f0(pasan) });
      c1 = (<><b>{f0(pasan)}</b>
        <small>{t(`pantalla_dir_${up ? "suben_nota" : "bajan_nota"}`)}</small></>);
      c2 = (<><b className={up ? "up" : "dn"}>{`${deltaTxt} pts`}</b>
        <small>{t("pantalla_dir_med_universo", {
          valor: resumen.cambio_mediano !== null ? formatearDelta(resumen.cambio_mediano, idioma) : sinDato,
        })}</small></>);
      c3 = (<><b>{nombreDe(primera)}</b>
        <small>{t("pantalla_dir_de_a", {
          previa: primera.nota_previa !== null ? f0(primera.nota_previa) : sinDato,
          nota: f0(primera.nota),
        })}</small></>);
    } else {
      const ins = resumen.posiciones_inscripciones;
      const est = metricaNumero(primera.metricas, "estrategias")
        ?? metricaNumero(primera.metricas, "veces");
      if (ins !== null) {
        const estTxt = est !== null ? f0(est) : sinDato;
        mobTop = t("pantalla_dir_entre", { a: estTxt, b: f0(ins) });
        mobSub = t("pantalla_dir_en_cartera", { n: f0(pasan) });
        c1 = (<><b>{f0(pasan)}</b>
          <small>{ins === 1 ? t("pantalla_dir_en_cartera_una")
            : t("pantalla_dir_en_carteras", { n: f0(ins) })}</small></>);
        c2 = (<><b>{t("pantalla_dir_entre", { a: estTxt, b: f0(ins) })}</b>
          <small>{t("pantalla_dir_max_coincidencia")}</small></>);
        const est2 = item.segunda
          ? (metricaNumero(item.segunda.metricas, "estrategias")
            ?? metricaNumero(item.segunda.metricas, "veces"))
          : null;
        if (item.segunda && est !== null && est2 === est) {
          c3 = (<><b>{`${nombreDe(primera)} ${t("pantalla_dir_y")} ${nombreDe(item.segunda)}`}</b>
            <small>{est === 1 ? t("pantalla_dir_cada_una_una")
              : t("pantalla_dir_cada_una", { n: estTxt })}</small></>);
        } else {
          c3 = (<><b>{nombreDe(primera)}</b>
            <small>{t("pantalla_dir_per_solo", { per: perTxt(primera.per) })}</small></>);
        }
      }
    }
  }

  return (
    <li>
      <Link prefetch={false} className="sg-dir-row" href={`/screener/${item.slug}`}>
        <span className="sg-dir-txt">
          <span className="sg-dir-tit">{t(`pantalla_${item.id}_titulo`)}</span>
          <span className="sg-dir-desc">{t(`pantalla_${item.id}_regla_corta`)}</span>
          {!item.disponible && <span className="sg-pendiente">{t("pantallas_pendiente")}</span>}
        </span>
        {hayDatos && c1 !== null && (
          <span className="sg-dir-mob"><b>{mobTop}</b><small>{mobSub}</small></span>
        )}
        <span className="sg-dir-c1">{c1}</span>
        <span className="sg-dir-c2">{c2}</span>
        <span className="sg-dir-c3">{c3}</span>
      </Link>
    </li>
  );
}
