"use client";

// Tabla de empresas de una pantalla: orden local, filtro de beneficio en PER bajo y fila desplegable.
import { useState, type ReactNode } from "react";
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { FamiliaPantalla, PantallaId } from "../catalogo";
import type { FilaPantalla, ResumenPantalla } from "../datos";
import {
  clampPct, etiquetaSector, formatearCap, formatearDelta, formatearNumero, formatearPerTxt,
  formatearPct, metricaNumero, nombreVisible, perVisible,
} from "./formato";

type ClaveOrden = "regla" | "nota" | "per" | "cre";

interface ConfigTabla {
  opts: [ClaveOrden, string][];
  desc: Record<ClaveOrden, string>;
  cols: string[];
}

function configDe(id: PantallaId): ConfigTabla {
  if (id === "per_bajo") {
    return {
      opts: [["regla", "per"], ["nota", "nota"]],
      desc: { regla: "per", nota: "nota_local", per: "per", cre: "per" },
      cols: ["num", "empresa", "sector", "per", "nota", "beneficio"],
    };
  }
  if (id === "roe") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: "nota", nota: "nota", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "roe_deuda", "nota", "per"],
    };
  }
  if (id === "pequenas") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: "nota", nota: "nota", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "cap_margen", "nota", "per"],
    };
  }
  if (id === "medianas") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: "nota", nota: "nota", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "val_fin", "nota", "cap"],
    };
  }
  if (id === "margen") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: "nota", nota: "nota", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "per_margen", "nota", "mes"],
    };
  }
  if (id === "crecimiento") {
    return {
      opts: [["regla", "fund"], ["cre", "mayor_crec"]],
      desc: { regla: "fund", nota: "fund", per: "fund", cre: "crec_local" },
      cols: ["num", "empresa", "sector", "ventas_fund", "nota", "per"],
    };
  }
  if (id === "caja") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: "nota", nota: "nota", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "caja_deuda", "nota", "per"],
    };
  }
  if (id === "top500" || id === "low500") {
    return {
      opts: [["regla", "nota"], ["per", "menor_per"]],
      desc: { regla: id === "top500" ? "nota" : "nota_asc", nota: "nota_local", per: "per_local", cre: "nota" },
      cols: ["num", "empresa", "sector", "nota_vennett", "per", "mes"],
    };
  }
  if (id === "subidas" || id === "bajadas") {
    return {
      opts: [["regla", "cambio"], ["nota", "nota"]],
      desc: { regla: id === "subidas" ? "cambio_sub" : "cambio_baj", nota: "nota_actual_local", per: "cambio_sub", cre: "cambio_sub" },
      cols: ["num", "empresa", "sector", "cambio_mes", "nota", "per"],
    };
  }
  if (id === "mas_usadas") {
    return {
      opts: [["regla", "uso"], ["nota", "nota"]],
      desc: { regla: "uso", nota: "nota_local", per: "uso", cre: "uso" },
      cols: ["num", "empresa", "sector", "carteras", "nota", "per"],
    };
  }
  return {
    opts: [["regla", "per"], ["nota", "nota"]],
    desc: { regla: "per", nota: "nota_local", per: "per", cre: "per" },
    cols: ["num", "empresa", "cap", "per_grupo", "nota", "mes"],
  };
}

export function TablaPantalla({ id, familia, filas, resumen }: {
  id: PantallaId; familia: FamiliaPantalla; filas: FilaPantalla[]; resumen: ResumenPantalla;
}) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const [sort, setSort] = useState<ClaveOrden>("regla");
  const [soloBen, setSoloBen] = useState(false);
  const cfg = configDe(id);
  const sinDato = t("pantalla_sin_dato");
  const f0 = (v: number) => formatearNumero(v, idioma, 0);
  const f1 = (v: number) => formatearNumero(v, idioma, 1);
  const per1 = (v: number | null) => formatearPerTxt(v, idioma, 1) ?? sinDato;
  const capCorto = (v: number | null) => formatearCap(v, idioma, true) ?? sinDato;
  const deltaCls = (v: number | null) => (v === null || v === 0 ? "" : v > 0 ? " sg-pos" : " sg-neg");
  const m = (f: FilaPantalla, clave: string) => metricaNumero(f.metricas, clave);

  let visibles = filas.slice();
  if (id === "per_bajo" && soloBen) {
    visibles = visibles.filter((f) => { const b = m(f, "beneficio_neto"); return b !== null && b > 0; });
  }
  if (sort === "nota") visibles = [...visibles].sort((a, b) => b.nota - a.nota);
  if (sort === "per") {
    visibles = [...visibles].sort((a, b) =>
      (perVisible(a.per) ?? 999) - (perVisible(b.per) ?? 999));
  }
  if (sort === "cre") {
    visibles = [...visibles].sort((a, b) =>
      (m(b, "crecimiento_ventas_pct") ?? -Infinity) - (m(a, "crecimiento_ventas_pct") ?? -Infinity));
  }

  const miniNota = (f: FilaPantalla): ReactNode => (
    <>
      <span className="sg-val-pri">{f1(f.nota)}</span>
      <span className="sg-bar-mini" aria-hidden="true">
        <i style={{ width: `${clampPct(f.nota, 100).toFixed(1)}%` }} />
      </span>
    </>
  );

  const celdas = (f: FilaPantalla): { m1: ReactNode; m2: ReactNode; m3: ReactNode } => {
    if (familia === "sector") {
      const med = resumen.per_grupo_mediana;
      const per = perVisible(f.per);
      const disc = med != null && per !== null && med > 0 ? Math.round((1 - per / med) * 100) : null;
      return {
        m1: (<>
          <span className="sg-val-pri">{per1(f.per)}</span>
          <span className="sg-val-sub">{disc !== null
            ? (disc > 0 ? t("pantalla_pct_debajo", { n: disc }) : t("pantalla_en_mediana")) : ""}</span>
          <span className="sg-bar-desk sg-has-med" aria-hidden="true">
            <i style={{ width: `${clampPct(per, med ?? 0).toFixed(1)}%` }} />
          </span>
        </>),
        m2: miniNota(f),
        m3: <span className={`sg-val-pri${deltaCls(f.delta)}`}>{f.delta !== null ? formatearDelta(f.delta, idioma) : sinDato}</span>,
      };
    }
    if (id === "per_bajo") {
      const ben = m(f, "beneficio_neto");
      return {
        m1: (<>
          <span className="sg-val-pri">{formatearPerTxt(f.per, idioma, 2) ?? sinDato}</span>
          {ben === null && <span className="sg-val-sub sg-mob-only">{sinDato}</span>}
        </>),
        m2: miniNota(f),
        m3: <span className={`sg-val-pri${ben !== null && ben < 0 ? " sg-neg" : ""}`}>{capCorto(ben)}</span>,
      };
    }
    if (id === "roe") {
      const roe = m(f, "roe_pct");
      const deu = m(f, "deuda_pn");
      return {
        m1: (<>
          <span className="sg-val-pri">{roe !== null ? `ROE ${formatearPct(roe, idioma, 0)}` : sinDato}</span>
          <span className="sg-val-sub">{deu !== null ? t("pantalla_fila_deuda_x", { valor: formatearNumero(deu, idioma, 2) }) : sinDato}</span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{per1(f.per)}</span>,
      };
    }
    if (id === "pequenas") {
      const mar = m(f, "margen_neto_pct");
      return {
        m1: (<>
          <span className="sg-val-pri">{capCorto(m(f, "capitalizacion_usd"))}</span>
          <span className="sg-val-sub">{t("pantalla_fila_margen", { valor: formatearPct(mar, idioma, 0) ?? sinDato })}</span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{per1(f.per)}</span>,
      };
    }
    if (id === "medianas") {
      const val = m(f, "nota_valuacion");
      const fin = m(f, "nota_financiacion");
      return {
        m1: (<>
          <span className="sg-val-pri">{t("pantalla_fila_val", { valor: val !== null ? f1(val) : sinDato })}</span>
          <span className="sg-val-sub">{t("pantalla_fila_fin", { valor: fin !== null ? f1(fin) : sinDato })}</span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{capCorto(m(f, "capitalizacion_usd"))}</span>,
      };
    }
    if (id === "margen") {
      const mar = m(f, "margen_neto_pct");
      return {
        m1: (<>
          <span className="sg-val-pri">{per1(f.per)}</span>
          <span className="sg-val-sub">{t("pantalla_fila_margen", { valor: formatearPct(mar, idioma, 0) ?? sinDato })}</span>
        </>),
        m2: miniNota(f),
        m3: <span className={`sg-val-pri${deltaCls(f.delta)}`}>{f.delta !== null ? formatearDelta(f.delta, idioma) : sinDato}</span>,
      };
    }
    if (id === "crecimiento") {
      const cre = m(f, "crecimiento_ventas_pct");
      const fun = m(f, "nota_fundamentales");
      return {
        m1: (<>
          <span className="sg-val-pri">{cre !== null
            ? `${formatearDelta(cre, idioma, 0)}${idioma === "en" ? "%" : " %"}` : sinDato}</span>
          <span className="sg-val-sub">{t("pantalla_fila_fund", { valor: fun !== null ? f1(fun) : sinDato })}</span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{per1(f.per)}</span>,
      };
    }
    if (id === "caja") {
      const caja = m(f, "caja_total");
      const deuda = m(f, "deuda_total");
      const ratio = caja !== null && deuda !== null && caja + deuda > 0
        ? (caja / (caja + deuda)) * 100 : 100;
      return {
        m1: (<>
          <span className="sg-val-pri">{capCorto(caja)}</span>
          <span className="sg-val-sub">{t("pantalla_fila_deuda_cap", { valor: capCorto(deuda) })}</span>
          <span className="sg-bar-desk" aria-hidden="true">
            <i style={{ width: `${ratio}%` }} />
          </span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{per1(f.per)}</span>,
      };
    }
    if (id === "top500" || id === "low500") {
      return {
        m1: (<>
          <span className="sg-val-pri">{f1(f.nota)}</span>
          <span className={`sg-val-sub sg-mob-only${deltaCls(f.delta)}`}>{f.delta !== null
            ? t("pantalla_delta_mes", { valor: formatearDelta(f.delta, idioma) }) : sinDato}</span>
          <span className="sg-bar-desk" aria-hidden="true">
            <i style={{ width: `${clampPct(f.nota, 100).toFixed(1)}%` }} />
          </span>
        </>),
        m2: <span className="sg-val-pri">{per1(f.per)}</span>,
        m3: <span className={`sg-val-pri${deltaCls(f.delta)}`}>{f.delta !== null ? formatearDelta(f.delta, idioma) : sinDato}</span>,
      };
    }
    if (id === "subidas" || id === "bajadas") {
      const lo = Math.min(f.nota_previa ?? 0, f.nota);
      const hi = Math.max(f.nota_previa ?? 0, f.nota);
      return {
        m1: (<>
          <span className={`sg-val-pri${deltaCls(f.delta)}`}>{f.delta !== null ? formatearDelta(f.delta, idioma) : sinDato}</span>
          <span className="sg-val-sub">{t("pantalla_dir_de_a", {
            previa: f.nota_previa !== null ? f0(f.nota_previa) : sinDato, nota: f0(f.nota),
          })}</span>
          <span className="sg-bar-desk" aria-hidden="true">
            <i className="sg-seg-jump" style={{ left: `${lo}%`, width: `${Math.max(2, hi - lo)}%` }} />
          </span>
        </>),
        m2: miniNota(f),
        m3: <span className="sg-val-pri">{per1(f.per)}</span>,
      };
    }
    const est = m(f, "estrategias") ?? m(f, "veces");
    const totE = resumen.posiciones_inscripciones;
    const ticks: ReactNode[] = [];
    if (est !== null && totE !== null) {
      const nTicks = Math.min(totE, 12);
      for (let i = 0; i < nTicks; i += 1) {
        ticks.push(<i key={i} className={i < est ? "sg-on" : undefined} />);
      }
    }
    return {
      m1: (<>
        <span className="sg-val-pri">{est !== null && totE !== null
          ? t("pantalla_dir_entre", { a: f0(est), b: f0(totE) }) : sinDato}</span>
        <span className="sg-val-sub sg-mob-only">{est !== null
          ? (est === 1 ? t("pantalla_estrategia_una") : t("pantalla_estrategias_muchas", { n: f0(est) }))
          : sinDato}</span>
        <span className="sg-seg-9" aria-hidden="true">{ticks}</span>
      </>),
      m2: miniNota(f),
      m3: <span className="sg-val-pri">{per1(f.per)}</span>,
    };
  };

  const subExtra = (f: FilaPantalla): ReactNode => {
    if (familia === "sector") {
      return f.nueva ? <span className="sg-tag-nueva">{t("pantalla_tag_nueva")}</span> : null;
    }
    if (id === "per_bajo") {
      const ben = m(f, "beneficio_neto");
      return (<>
        <span className="sg-co-extra sg-co-mob-only">{etiquetaSector(f.sector, t)}</span>
        {ben !== null && ben < 0 && (
          <span className="sg-perd-mark">{t("pantalla_declara_perdidas")}</span>)}
      </>);
    }
    return (<>
      <span className="sg-co-extra sg-co-mob-only">{etiquetaSector(f.sector, t)}</span>
      {f.nueva && familia === "combinada" && (
        <span className="sg-tag-nueva">{t("pantalla_tag_nueva")}</span>)}
    </>);
  };

  const detalle = (f: FilaPantalla): ReactNode => {
    const pilares: [string, number | null][] = [
      ["valoracion", m(f, "nota_valuacion")],
      ["financiacion", m(f, "nota_financiacion")],
      ["fundamentales", m(f, "nota_fundamentales")],
    ];
    const estFacts = m(f, "estrategias") ?? m(f, "veces");
    const hechos: [string, string][] = [
      ["sector", etiquetaSector(f.sector, t)],
      ["per", per1(f.per)],
      ["nota_anterior", f.nota_previa !== null
        ? `${f1(f.nota_previa)} (${f.delta !== null ? formatearDelta(f.delta, idioma) : sinDato})`
        : sinDato],
      ["roe", formatearPct(m(f, "roe_pct"), idioma, 1) ?? sinDato],
      ["margen_neto", formatearPct(m(f, "margen_neto_pct"), idioma, 1) ?? sinDato],
      ["crec_ventas", formatearPct(m(f, "crecimiento_ventas_pct"), idioma, 1) ?? sinDato],
      ["deuda_pn", m(f, "deuda_pn") !== null
        ? `${formatearNumero(m(f, "deuda_pn") as number, idioma, 2)}x` : sinDato],
      ["cap", formatearCap(m(f, "capitalizacion_usd"), idioma, false) ?? sinDato],
      ["caja", formatearCap(m(f, "caja_total"), idioma, false) ?? sinDato],
      ["deuda_total", formatearCap(m(f, "deuda_total"), idioma, false) ?? sinDato],
      ["beneficio", formatearCap(m(f, "beneficio_neto"), idioma, false) ?? sinDato],
      ["en_estrategias", estFacts !== null
        ? (estFacts === 1 ? t("pantalla_estrategia_una") : t("pantalla_estrategias_muchas", { n: f0(estFacts) }))
        : t("pantalla_ninguna_estrategia")],
    ];
    return (
      <div className="sg-detail">
        <div className="sg-pillars">
          {pilares.map(([clave, valor]) => (
            <div key={clave}>
              <div className="sg-pil-hd">
                <span>{t(`pantalla_pilar_${clave}`)}</span>
                <b>{valor !== null ? `${f1(valor)} / 9` : sinDato}</b>
              </div>
              <div className="sg-pil-track" aria-hidden="true">
                <i style={{ width: `${clampPct(valor, 9).toFixed(1)}%` }} />
              </div>
            </div>
          ))}
        </div>
        <dl className="sg-facts">
          {hechos.map(([clave, valor]) => (
            <div key={clave}><dt>{t(`pantalla_hecho_${clave}`)}</dt><dd>{valor}</dd></div>
          ))}
        </dl>
      </div>
    );
  };

  const filaJsx = (f: FilaPantalla, idx: number): ReactNode => {
    const cel = celdas(f);
    const nombre = nombreVisible(f.ticker, f.nombre) ?? f.ticker;
    const ctx = familia === "sector"
      ? capCorto(m(f, "capitalizacion_usd")) : etiquetaSector(f.sector, t);
    return (
      <details key={f.ticker} className="sg-row">
        <summary>
          <span className="sg-c-rk">{f0(idx + 1)}</span>
          <span className="sg-c-co">
            <span className="sg-co-nom">{nombre}</span>
            <span className="sg-co-sub">
              <span className="sg-tk">{f.ticker}</span>
              {subExtra(f)}
            </span>
          </span>
          <span className="sg-c-ctx">{ctx}</span>
          <span className="sg-c-m1">{cel.m1}</span>
          <span className="sg-c-m2">{cel.m2}</span>
          <span className="sg-c-m3">{cel.m3}</span>
        </summary>
        {detalle(f)}
      </details>
    );
  };

  const caution = id === "per_bajo" ? t("pantalla_caution_per_bajo")
    : id === "mas_usadas" ? t("pantalla_caution_mas_usadas") : null;
  const ultima = filas[filas.length - 1];
  const corte = id === "mas_usadas" && ultima && filas.length < resumen.total_pasan
    ? (m(ultima, "estrategias") ?? m(ultima, "veces")) : null;
  const en1280 = id === "top500" || id === "low500";

  return (
    <section className={`sg-sheet sg-tabla-hoja${en1280 ? " sg-tabla-sp" : ""}`} aria-label={t(`pantalla_col_${cfg.cols[1]}`)}>
      <div className="sg-bar">
        <div className="sg-bar-info">
          <b>{t("pantalla_tabla_mostradas", { n: f0(visibles.length) })}
            {resumen.total_pasan > visibles.length
              && t("pantalla_tabla_de_pasan", { pasan: f0(resumen.total_pasan) })}</b>
          <span>{t("pantalla_tabla_orden", { orden: t(`pantalla_ordendesc_${cfg.desc[sort]}`) })}</span>
        </div>
        <div className="sg-bar-ctrl">
          {id === "per_bajo" && (
            <button type="button" className="sg-chk" aria-pressed={soloBen}
              onClick={() => setSoloBen(!soloBen)}>
              {t("pantalla_solo_beneficio")}
            </button>
          )}
          <div className="sg-sort" role="group" aria-label={t("pantalla_ordenar_aria")}>
            {cfg.opts.map(([clave, etiqueta]) => (
              <button key={clave} type="button" aria-pressed={sort === clave}
                data-sort={clave} onClick={() => setSort(clave)}>
                {t(`pantalla_orden_${etiqueta}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {caution && <div className="sg-caution">{caution}</div>}
      <div className="sg-cols" aria-hidden="true">
        <span className="sg-r">{t(`pantalla_col_${cfg.cols[0]}`)}</span>
        <span>{t(`pantalla_col_${cfg.cols[1]}`)}</span>
        <span className="sg-c-ctx">{t(`pantalla_col_${cfg.cols[2]}`)}</span>
        <span className="sg-r">{t(`pantalla_col_${cfg.cols[3]}`)}</span>
        <span className="sg-r">{t(`pantalla_col_${cfg.cols[4]}`)}</span>
        <span className="sg-r sg-c-m3">{t(`pantalla_col_${cfg.cols[5]}`)}</span>
      </div>
      {visibles.length > 0
        ? visibles.map((f, i) => filaJsx(f, i))
        : <div className="sg-caution">{t("pantalla_ninguna_fila_filtro")}</div>}
      <div className="sg-sheet-foot">
        {corte !== null && (
          <div className="sg-tie-note">
            {t("pantalla_empate_mas_usadas", {
              n: f0(corte),
              estrategia: corte === 1 ? t("pantalla_palabra_estrategia") : t("pantalla_palabra_estrategias"),
              shown: f0(filas.length),
              pasan: f0(resumen.total_pasan),
            })}
          </div>
        )}
        <span>{t("pantalla_pie_nota_tabla")}</span>
        <Link prefetch={false} href="/aprender">{t("pantalla_pie_como_calcula")}</Link>
      </div>
    </section>
  );
}
