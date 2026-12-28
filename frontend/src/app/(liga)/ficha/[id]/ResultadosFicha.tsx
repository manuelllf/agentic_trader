"use client";

// Resultados de la ficha como v16: semana cerrada primero, 8 métricas planas, quitadas y jornadas. La gráfica vive fuera de las pestañas.

import { useState } from "react";
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale, type Locale } from "@/i18n/locale";
import type { Ficha, Receta, RendimientoFicha } from "@/lib/liga/api";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { OBSERVACIONES_MINIMAS } from "@/lib/liga/grafica";
import { claseDe } from "../../liga/ListaRanking";
import { AportesFicha } from "./AportesFicha";
import { cifraSemana } from "./CabezaFicha";
import { BloquePrivado } from "./MetodologiaFicha";

type Quitada = {
  ticker: string;
  jornada: number | null;
  rentabilidad: number | null;
  estrategia: number | null;
  puntos: number | null;
};

type RendimientoExt = RendimientoFicha & { quitadas?: Quitada[] };
type RecetaExt = Receta & { nombres?: Record<string, string> };

type Dato = "rent" | "vs";
const DATOS: Dato[] = ["rent", "vs"];
const ETIQUETA_DATO: Record<Dato, string> = {
  rent: "ficha_dato_rent",
  vs: "ficha_dato_vs",
};
const ESPACIO_DURO = "\u00A0";

const numero = (v: number, decimales: number, locale: Locale) =>
  new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(v);

const ratio = (v: number | null | undefined, locale: Locale) =>
  v == null || !Number.isFinite(v) ? "-" : numero(v, 2, locale);

const fraccion = (v: number | null | undefined, locale: Locale) =>
  v == null || !Number.isFinite(v) ? "-" : porcentaje(v * 100, 1, locale).replace(/^\+/, "");

const Chevron = () => (
  <svg className="chev" viewBox="0 0 8 14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <path d="m1 1 6 6-6 6" />
  </svg>
);

/** Primera línea de Resultados: la semana en curso o la última cerrada con su diferencia. */
export function BloqueCerradaFicha({ ficha }: { ficha: Ficha }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const c = cifraSemana(ficha);
  if (!c) {
    return (
      <p className="fi-frase">
        {t(ficha.estado === "proxima" || ficha.estado === "apuntada" ? "app_ficha_cartera_prox" : "app_ficha_cartera_hoy")}
      </p>
    );
  }
  const clase = claseDe(c.dif);
  return (
    <div className="fi-cerrada">
      <b className="num">{porcentaje(c.valor, 1, locale)}</b>
      <span className="fi-cerrada-etiq">{t(c.clave)}</span>
      {c.dif != null && (
        <span className={`fi-cerrada-dif num ${clase || "igual"}-t`}>
          {t("app_ficha_frente_sp_linea", { dif: signo(c.dif, 1, locale) })}
        </span>
      )}
    </div>
  );
}

/** Las 8 métricas clave y la nota de la serie; se reutiliza en móvil y en escritorio. */
export function BloqueMetricasFicha({ ficha }: { ficha: Ficha }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const rendimiento = ficha.rendimiento ?? null;
  const serie = rendimiento?.serie ?? [];
  const conSerie = rendimiento != null && rendimiento.estado !== "privado" && rendimiento.estado !== "sin_datos" && serie.length > 0;

  if (rendimiento?.estado === "privado") {
    return <p className="fi-pie">{t("strategies_daily_performance_private")}</p>;
  }
  if (!conSerie) {
    return <p className="fi-pie">{t("strategies_daily_performance_empty")}</p>;
  }

  const metricas = rendimiento.metricas;
  const fin = serie[serie.length - 1]!;
  const pesos = ficha.posiciones.map((p) => Number(p.peso ?? 0));
  const hayCartera = pesos.length > 0;
  const efectivo = Math.max(0, 100 - pesos.reduce((a, p) => a + p, 0));
  const pocas = metricas != null && metricas.observaciones < OBSERVACIONES_MINIMAS;

  const datos: [string, string][] = [
    [t("ficha_total"), porcentaje(fin.estrategia, 1, locale)],
    ["S&P", porcentaje(fin.sp500, 1, locale)],
    [t("ficha_volatilidad"), fraccion(metricas?.volatilidad, locale)],
    [t("app_ficha_caida_maxima"), fraccion(metricas?.max_drawdown, locale)],
    ["Sharpe", ratio(metricas?.sharpe, locale)],
    ["Sortino", ratio(metricas?.sortino, locale)],
    [t("ficha_posiciones"), hayCartera || ficha.casa !== "omega" ? String(pesos.length) : "-"],
    [t("ficha_mayor_peso"), hayCartera ? `${numero(Math.max(...pesos), 1, locale)}${ESPACIO_DURO}%` : "-"],
  ];

  const conEfectivo = hayCartera && efectivo > 0.1;
  const textoPocas = pocas ? t("app_ficha_pocas_sesiones", { min: OBSERVACIONES_MINIMAS }) : null;
  const notaPocas = textoPocas && conEfectivo
    ? textoPocas.replace(/\s*(Dividendos incluidos|Dividends included)\.\s*$/i, "").trim()
    : textoPocas;
  const pieSerie = [
    notaPocas,
    conEfectivo ? t("app_ficha_con_dividendos", { cash: numero(efectivo, 1, locale) }) : null,
    rendimiento.provisional_hasta ? t("app_ficha_provisional") : null,
    rendimiento.incompleta ? t("strategies_incomplete_series_note") : null,
  ].filter(Boolean).join(" ") || rendimiento.metodologia;

  return (
    <div className="fi-serie-bloque">
      <div className="fi-datos">
        {datos.map(([etiqueta, valor]) => (
          <div className="fi-metrica" key={etiqueta}>
            <span>{etiqueta}</span>
            <b className="num">{valor}</b>
          </div>
        ))}
      </div>
      {pieSerie && <p className="fi-pie">{pieSerie}</p>}
    </div>
  );
}

/** Empresas quitadas, historial de jornadas y enlace a la clasificación (lista móvil o tabla escritorio). */
export function BloqueJornadasFicha({
  ficha,
  escritorio = false,
  conPie = true,
}: {
  ficha: Ficha;
  escritorio?: boolean;
  conPie?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [dato, setDato] = useState<Dato>("rent");
  const ciclar = () => setDato((d) => DATOS[(DATOS.indexOf(d) + 1) % DATOS.length] ?? "rent");

  const rendimiento = (ficha.rendimiento ?? null) as RendimientoExt | null;
  const receta = (ficha.receta ?? null) as RecetaExt | null;
  const mercado = ficha.mercado ?? null;
  const jornadas = [...ficha.jornadas].sort((a, b) => a.numero - b.numero);
  const resueltas = jornadas.filter((j) => j.rentabilidad !== null && j.rentabilidad !== undefined);
  const ultima = jornadas[jornadas.length - 1];
  const enCurso = ultima && (ultima.rentabilidad === null || ultima.rentabilidad === undefined) && mercado ? ultima : null;

  const quitadas = rendimiento?.quitadas ?? [];
  const nombres = receta?.nombres ?? {};
  // Las de la casa no traen nombres en la receta: se usan los de la cartera.
  const nombresAportes: Record<string, string> = {
    ...Object.fromEntries(ficha.posiciones.flatMap((p) => (p.nombre ? [[p.ticker, p.nombre]] : []))),
    ...nombres,
  };

  const textoQuitada = (q: Quitada) => {
    if (q.jornada == null) return t("app_ficha_quitada_proxima");
    if (q.puntos != null) {
      const points = numero(Math.abs(q.puntos), 1, locale);
      return t(q.puntos >= 0 ? "app_ficha_quitada_mejor" : "app_ficha_quitada_peor", { round: q.jornada, points });
    }
    if (q.rentabilidad != null && q.estrategia != null) {
      return t("app_ficha_quitada_desde", {
        round: q.jornada,
        ret: porcentaje(q.rentabilidad, 1, locale),
        mine: porcentaje(q.estrategia, 1, locale),
      });
    }
    return t("app_ficha_quitada_solo", { round: q.jornada });
  };

  const datoDe = (j: Ficha["jornadas"][number]): { texto: string; clase: string } => {
    const rent = j.rentabilidad == null ? null : Number(j.rentabilidad);
    const sp = j.sp500 == null ? null : Number(j.sp500);
    const vs = rent !== null && sp !== null ? rent - sp : null;
    if (dato === "vs") return { texto: vs === null ? "-" : signo(vs, 1, locale), clase: claseDe(vs) };
    return { texto: rent === null ? "-" : porcentaje(rent, 1, locale), clase: claseDe(rent) };
  };

  const pildora = (texto: string, clase: string) => (
    <button
      type="button"
      className={`lv-pildora${clase ? ` ${clase}` : ""}`}
      onClick={ciclar}
      aria-label={`${texto}, ${t("league_cambiar_dato")}`}
    >
      {texto}
    </button>
  );

  return (
    <div className="fi-jornadas-bloque">
      <AportesFicha aportes={rendimiento?.aportes} nombres={nombresAportes} />
      {quitadas.length > 0 && (
        <section className="fi-sec">
          <h2 className="fi-h2">{t("app_ficha_quitadas_h")}</h2>
          <ul className="fi-lista-plana">
            {quitadas.map((q, idx) => (
              <li className={`fi-emp-fila${idx > 0 ? " sep" : ""}`} key={q.ticker}>
                <div className="fi-emp-izq">
                  <b>{nombres[q.ticker] ?? q.ticker}</b>
                  <small>{textoQuitada(q)}</small>
                </div>
                {q.rentabilidad != null && (
                  <span className="lv-pildora num">{porcentaje(q.rentabilidad, 1, locale)}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(resueltas.length > 0 || enCurso) && (
        <section className="fi-sec">
          <div className="fi-sec-cab">
            <h2 className="fi-h2">{t("app_ficha_jornadas_h")}</h2>
            {!escritorio && (
              <button type="button" className="fi-cab-ciclo" onClick={ciclar}>
                {t(ETIQUETA_DATO[dato])}
              </button>
            )}
          </div>
          <p className="fi-mini">
            {t("app_ficha_jornadas_resumen", { count: resueltas.length })}
          </p>

          {escritorio ? (
            <div className="fi-tabla-jornadas" role="table" aria-label={t("app_ficha_jornadas_h")}>
              <div className="fi-tj-cab" role="row">
                <span role="columnheader">{t("app_ficha_jornada_col")}</span>
                <span role="columnheader" className="der">{t("ficha_dato_rent")}</span>
                <span role="columnheader" className="der">{t("app_ficha_sp_col")}</span>
                <span role="columnheader" className="der">{t("ficha_dato_vs")}</span>
              </div>
              {enCurso && mercado && (
                <div className="fi-tj-fila" role="row">
                  <span className="fi-tj-nom" role="cell">
                    <b>{t("ficha_jornada", { round: enCurso.numero })}</b>
                    <small>{t("app_ficha_jornada_en_curso")}</small>
                  </span>
                  <span className={`fi-tj-num num der${mercado.diferencia != null ? ` ${claseDe(mercado.diferencia)}-t` : ""}`} role="cell">
                    {mercado.rentabilidad == null ? "-" : porcentaje(Number(mercado.rentabilidad), 1, locale)}
                  </span>
                  <span className={`fi-tj-num num der muted-t`} role="cell">
                    {mercado.sp500 == null ? "-" : porcentaje(Number(mercado.sp500), 1, locale)}
                  </span>
                  <span className={`fi-tj-num num der${mercado.diferencia != null ? ` ${claseDe(mercado.diferencia)}-t` : ""}`} role="cell">
                    {mercado.diferencia == null ? "-" : signo(Number(mercado.diferencia), 1, locale)}
                  </span>
                </div>
              )}
              {[...resueltas].reverse().map((j) => {
                const rent = j.rentabilidad == null ? null : Number(j.rentabilidad);
                const sp = j.sp500 == null ? null : Number(j.sp500);
                const vs = rent !== null && sp !== null ? rent - sp : null;
                return (
                  <div className="fi-tj-fila" role="row" key={j.numero}>
                    <span className="fi-tj-nom" role="cell">
                      <b>{t("ficha_jornada", { round: j.numero })}</b>
                    </span>
                    <span className={`fi-tj-num num der${rent != null ? ` ${claseDe(rent)}-t` : ""}`} role="cell">
                      {rent == null ? "-" : porcentaje(rent, 1, locale)}
                    </span>
                    <span className="fi-tj-num num der muted-t" role="cell">
                      {sp == null ? "-" : porcentaje(sp, 1, locale)}
                    </span>
                    <span className={`fi-tj-num num der${vs != null ? ` ${claseDe(vs)}-t` : ""}`} role="cell">
                      {vs == null ? "-" : signo(vs, 1, locale)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <ul className="fi-lista-plana">
              {enCurso && mercado && (
                <li className="fi-emp-fila">
                  <div className="fi-emp-izq">
                    <b>{t("ficha_jornada", { round: enCurso.numero })}</b>
                    <small>{t("app_ficha_jornada_en_curso")}</small>
                  </div>
                  {dato === "vs"
                    ? pildora(
                      mercado.diferencia == null ? "-" : signo(Number(mercado.diferencia), 1, locale),
                      claseDe(mercado.diferencia),
                    )
                    : pildora(
                      mercado.rentabilidad == null ? "-" : porcentaje(Number(mercado.rentabilidad), 1, locale),
                      claseDe(mercado.diferencia),
                    )}
                </li>
              )}
              {[...resueltas].reverse().map((j, idx) => {
                const { texto, clase } = datoDe(j);
                const sub = j.sp500 != null
                  ? t("app_ficha_jornada_detalle", { sp: porcentaje(Number(j.sp500), 1, locale) })
                  : undefined;
                return (
                  <li key={j.numero} className={`fi-emp-fila${idx > 0 || Boolean(enCurso) ? " sep" : ""}`}>
                    <div className="fi-emp-izq">
                      <b>{t("ficha_jornada", { round: j.numero })}</b>
                      {sub && <small>{sub}</small>}
                    </div>
                    {pildora(texto, clase)}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <Link className="fi-fila-enlace acento sep" href="/liga?vista=tabla">
        <span>{t("ficha_ver_clasificacion")}</span>
        <Chevron />
      </Link>

      {conPie && (
        <p className="fi-pie">
          {t("ficha_resultados_pie")}
          {!ficha.casa && <><br />{t("strategies_user_strategy_disclaimer")}</>}
        </p>
      )}
    </div>
  );
}

export function ResultadosFicha({ ficha }: { ficha: Ficha }) {
  const t = useTranslations();
  const rendimiento = ficha.rendimiento ?? null;
  const serie = rendimiento?.serie ?? [];
  const conSerie = rendimiento != null && rendimiento.estado !== "privado" && rendimiento.estado !== "sin_datos" && serie.length > 0;
  const jornadas = [...ficha.jornadas].sort((a, b) => a.numero - b.numero);
  const resueltas = jornadas.filter((j) => j.rentabilidad !== null && j.rentabilidad !== undefined);
  const ultima = jornadas[jornadas.length - 1];
  const enCurso = ultima && (ultima.rentabilidad === null || ultima.rentabilidad === undefined) && ficha.mercado ? ultima : null;

  if (!conSerie && resueltas.length === 0 && !enCurso) {
    if (rendimiento?.estado === "privado") {
      return <BloquePrivado titulo={t("app_ficha_sin_resultados_t")} texto={t("strategies_daily_performance_private")} />;
    }
    return <BloquePrivado titulo={t("app_ficha_sin_resultados_t")} texto={t("app_ficha_sin_resultados_d")} />;
  }

  return (
    <div className="fi-resultados">
      <BloqueCerradaFicha ficha={ficha} />
      <BloqueMetricasFicha ficha={ficha} />
      <BloqueJornadasFicha ficha={ficha} />
    </div>
  );
}
