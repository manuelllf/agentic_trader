"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { localeTag, type Locale } from "@/i18n/locale";
import type { RendimientoFicha } from "@/lib/liga/api";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { PERIODOS, indiceCercano, ventana, type Periodo, type PuntoSerie } from "@/lib/liga/grafica";
import { claseRetorno } from "./claseRetorno";
import { GraficaEsqueleto } from "./Esqueleto";
import "./grafica.css";

const ETIQUETA: Record<Periodo, string> = {
  dia: "strategies_period_1d",
  semana: "strategies_period_1s",
  mes: "strategies_period_1m",
  ano: "strategies_period_1a",
  lustro: "strategies_period_5a",
  total: "strategies_period_todo",
};

const ETIQUETA_ARIA: Record<Periodo, string> = {
  dia: "strategies_period_1d_aria",
  semana: "strategies_period_1s_aria",
  mes: "strategies_period_1m_aria",
  ano: "strategies_period_1a_aria",
  lustro: "strategies_period_5a_aria",
  total: "strategies_period_todo_aria",
};

/** Selector único de los seis periodos para todas las gráficas de la liga. */
export function SelectorPeriodos({
  valor,
  onElegir,
  etiquetaGrupo,
  className,
}: {
  valor: Periodo;
  onElegir: (periodo: Periodo) => void;
  etiquetaGrupo?: string;
  className?: string;
}) {
  const t = useTranslations();
  const indice = Math.max(0, PERIODOS.indexOf(valor));
  return (
    <div
      className={className ? `fi-periodos ${className}` : "fi-periodos"}
      role="group"
      aria-label={etiquetaGrupo ?? t("strategies_period_group")}
    >
      <div className="fi-periodos-pista">
        <span className="fi-periodo-pill" aria-hidden="true" style={{ "--i": indice } as CSSProperties} />
        {PERIODOS.map((p) => (
          <button
            key={p}
            type="button"
            className={`fi-periodo-btn${p === valor ? " activo" : ""}`}
            aria-pressed={p === valor}
            aria-label={t(ETIQUETA_ARIA[p])}
            onClick={() => onElegir(p)}
          >
            {t(ETIQUETA[p])}
          </button>
        ))}
      </div>
    </div>
  );
}

const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);
const PAD_X = 16;

/** Gráfica Estrategia vs S&P compartida (v16): dominio justo, área suave, rejilla sutil y dos chips máx/mín que nunca tapan una curva. */
export function GraficaRendimiento({
  serie,
  serieDia,
  locale,
  periodo: periodoExterno,
  onPeriodo,
  alto = 176,
  puntosFinales = false,
  sinSelector = false,
  cargando = false,
  error = null,
  onReintentar,
  etiquetaGrupo,
}: {
  serie: readonly PuntoSerie[];
  /** Puntos intradía del día cuando la pantalla los carga aparte; `undefined` usa los cierres diarios. */
  serieDia?: readonly PuntoSerie[] | null;
  metricas?: RendimientoFicha["metricas"];
  locale: Locale;
  periodo?: Periodo;
  onPeriodo?: (p: Periodo) => void;
  alto?: number;
  puntosFinales?: boolean;
  /** La pantalla pinta su propio selector o no lo necesita (muestrario). */
  sinSelector?: boolean;
  cargando?: boolean;
  error?: string | null;
  onReintentar?: () => void;
  etiquetaGrupo?: string;
}) {
  const t = useTranslations();
  const contenedor = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(320);
  const [periodoInterno, setPeriodoInterno] = useState<Periodo>("total");
  const [cursor, setCursor] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const activo = periodoExterno ?? periodoInterno;
  const hayHistorial = serie.length >= 2;
  const puntos = activo === "dia"
    ? (serieDia !== undefined ? [...(serieDia ?? [])] : ventana(serie, "dia"))
    : ventana(serie, activo);
  const m = puntos.length;
  const hayCurva = m >= 2;

  useEffect(() => {
    const elemento = contenedor.current;
    if (!elemento) return;
    const observador = new ResizeObserver(([entrada]) => setAncho(Math.max(200, entrada.contentRect.width)));
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [hayCurva]);

  const elegir = (p: Periodo) => {
    if (periodoExterno === undefined) setPeriodoInterno(p);
    setCursor(null);
    onPeriodo?.(p);
  };
  const selector = !sinSelector
    ? <SelectorPeriodos valor={activo} onElegir={elegir} etiquetaGrupo={etiquetaGrupo} />
    : null;

  if (!hayHistorial) {
    return <p className="fi-pie fi-graf-vacia">{t("strategies_chart_insufficient_data")}</p>;
  }

  if (error !== null) {
    return (
      <div className="fi-graf-bloque">
        <div className="fi-graf fi-graf-estado" style={{ minHeight: alto }}>
          <div className="fi-graf-error" role="alert">
            <p>{error || t("strategies_chart_error")}</p>
            <button type="button" className="fi-graf-reintentar" onClick={() => onReintentar?.()}>
              {t("strategies_retry")}
            </button>
          </div>
        </div>
        <div className="fi-graf-fechas" aria-hidden="true"><span /><span /></div>
        {selector}
      </div>
    );
  }

  if (!hayCurva) {
    if (cargando) return <GraficaEsqueleto alto={alto} selector={selector} />;
    return (
      <div className="fi-graf-bloque">
        <div className="fi-graf fi-graf-estado" style={{ minHeight: alto }} role="status" aria-busy={cargando || undefined}>
          <p className="fi-pie">{t("strategies_chart_insufficient_data")}</p>
        </div>
        <div className="fi-graf-fechas" aria-hidden="true"><span /><span /></div>
        {selector}
      </div>
    );
  }

  const corta = new Intl.DateTimeFormat(localeTag(locale), { day: "numeric", month: "short", timeZone: "UTC" });
  const dia = (iso: string) => corta.format(aFecha(iso)).replace(/\.$/, "");
  const etiquetaPunto = (p: PuntoSerie) => (activo === "dia" && p.hora ? p.hora : dia(p.dia));

  const opciones = PERIODOS;
  const ee = puntos.map((p) => p.estrategia);
  const ss = puntos.map((p) => p.sp500);
  let lo = Math.min(...ee, ...ss);
  let hi = Math.max(...ee, ...ss);
  // El dominio se ensancha para dibujar, pero los chips solo pueden decir valores reales.
  const loReal = lo;
  const hiReal = hi;
  if (hi - lo < 0.05) { hi += 1; lo -= 1; }
  const yTop = 16;
  const yBot = alto - 16;
  const x = (k: number) => (k / (m - 1)) * ancho;
  const y = (v: number) => yTop + ((hi - v) / (hi - lo)) * (yBot - yTop);
  const snap = (v: number) => Math.floor(v) + 0.5;
  const linea = (vs: number[]) => vs.map((v, k) => `${k && !puntos[k]?.salto ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");

  // Chips máx/mín: prefieren la derecha a su altura; si una curva entra a 4 px, pasan a la izquierda.
  const rectaLibre = (topChip: number, wChip: number, lado: "izq" | "der") => {
    const x0 = lado === "der" ? ancho - PAD_X - wChip : PAD_X;
    const x1 = x0 + wChip;
    const y0 = topChip;
    const y1 = topChip + 20;
    for (const vals of [ee, ss]) {
      for (let k = 0; k < m; k++) {
        const dentro = (px: number, py: number) => px >= x0 - 4 && px <= x1 + 4 && py >= y0 - 4 && py <= y1 + 4;
        if (dentro(x(k), y(vals[k]!))) return false;
        if (k < m - 1 && !puntos[k + 1]?.salto) {
          const ax = x(k), ay = y(vals[k]!), bx = x(k + 1), by = y(vals[k + 1]!);
          const pasos = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay)));
          for (let qSeg = 1; qSeg < pasos; qSeg++) {
            const f = qSeg / pasos;
            if (dentro(ax + (bx - ax) * f, ay + (by - ay) * f)) return false;
          }
        }
      }
    }
    return true;
  };
  const colocaChip = (yCentro: number, wChip: number) => {
    const yBase = Math.max(0, Math.min(alto - 20, yCentro - 10));
    for (const lado of ["der", "izq"] as const) {
      for (const off of [0, 2, 4, 6, -2]) {
        const top = yBase + off;
        if (top < 0 || top + 20 > alto) continue;
        if (rectaLibre(top, wChip, lado)) return { lado, top };
      }
    }
    return { lado: "der" as const, top: yBase };
  };
  const textoMax = porcentaje(hiReal, 1, locale);
  const textoMin = porcentaje(loReal, 1, locale);
  const estiloChip = (c: { lado: "izq" | "der"; top: number }) => c.lado === "izq"
    ? { top: c.top, left: PAD_X } : { top: c.top, right: PAD_X };

  const i = cursor !== null && cursor < m ? cursor : m - 1;
  const leyendo = cursor !== null;
  const ei = ee[i] ?? 0;
  const si = ss[i] ?? 0;
  const dif = ei - si;

  const mover = (e: PointerEvent<SVGSVGElement>) => {
    const caja = e.currentTarget.getBoundingClientRect();
    setCursor(indiceCercano(e.clientX - caja.left, 0, caja.width || ancho, m));
  };

  const gidArea = `g${uid}a`;
  const gidVert = `g${uid}v`;
  const opsH = [0.06, 0.045, 0.028, 0.01];
  const fechasHoras = activo === "dia" && puntos[0]?.hora && puntos[m - 1]?.hora;

  return (
    <div className="fi-graf-bloque">
      <div ref={contenedor} className={`fi-graf${cargando ? " atenuada" : ""}`}>
        <svg
          viewBox={`0 0 ${ancho} ${alto}`}
          style={{ height: alto }}
          role="img"
          aria-label={t("strategies_chart_aria")}
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") e.currentTarget.setPointerCapture?.(e.pointerId);
            mover(e);
          }}
          onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) mover(e); }}
          onPointerUp={() => setCursor(null)}
          onPointerCancel={() => setCursor(null)}
          onPointerLeave={() => setCursor(null)}
        >
          <defs>
            <linearGradient id={gidArea} gradientUnits="userSpaceOnUse" x1="0" y1={yTop} x2="0" y2={alto}>
              <stop offset="0" style={{ stopColor: "var(--fi-linea, var(--ink))" }} stopOpacity={0.18} />
              <stop offset="1" style={{ stopColor: "var(--fi-linea, var(--ink))" }} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={gidVert} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={alto}>
              <stop offset="0" style={{ stopColor: "var(--ink)" }} stopOpacity={0.06} />
              <stop offset="1" style={{ stopColor: "var(--ink)" }} stopOpacity={0} />
            </linearGradient>
          </defs>
          {opsH.map((op, hi2) => (
            <line key={hi2} x1={0} x2={ancho} y1={snap(yTop + (hi2 / 3) * (yBot - yTop))} y2={snap(yTop + (hi2 / 3) * (yBot - yTop))}
              stroke="var(--ink)" strokeOpacity={op} strokeWidth={1} />
          ))}
          {[1, 2, 3, 4, 5].map((vi) => (
            <line key={vi} x1={(vi / 6) * ancho} x2={(vi / 6) * ancho} y1={0} y2={alto} stroke={`url(#${gidVert})`} strokeWidth={1} />
          ))}
          {lo <= 0 && hi >= 0 && (
            <line x1={0} x2={ancho} y1={snap(y(0))} y2={snap(y(0))} stroke="var(--ink)" strokeOpacity={0.16} strokeWidth={1} strokeDasharray="2 4" />
          )}
          <path d={`${linea(ee)}L${ancho.toFixed(1)},${alto}L0,${alto}Z`} fill={`url(#${gidArea})`} />
          <path d={linea(ss)} fill="none" stroke="var(--fi-sp, var(--muted))" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
          <path d={linea(ee)} fill="none" stroke="var(--fi-linea, var(--ink))" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {puntosFinales && (
            <>
              <circle cx={ancho} cy={y(ss[m - 1]!)} r={3} fill="var(--fi-sp, var(--muted))" />
              <circle cx={ancho} cy={y(ee[m - 1]!)} r={3} fill="var(--fi-linea, var(--ink))" />
            </>
          )}
          {cursor !== null && (
            <>
              <line x1={x(i)} x2={x(i)} y1={0} y2={alto} stroke="var(--ink)" strokeOpacity={0.35} strokeWidth={1} />
              <circle cx={x(i)} cy={y(ss[i] ?? 0)} r={3.5} fill="var(--fi-sp, var(--muted))" stroke="var(--bg)" strokeWidth={1.5} />
              <circle cx={x(i)} cy={y(ee[i] ?? 0)} r={4} fill="var(--fi-linea, var(--ink))" stroke="var(--bg)" strokeWidth={1.5} />
            </>
          )}
        </svg>
        {!leyendo && (
          <>
            <span className="fi-graf-pastilla" style={estiloChip(colocaChip(yTop, ancho ? textoMax.length * 7.5 + 12 : 60))} aria-hidden="true">{textoMax}</span>
            {hiReal !== loReal && (
              <span className="fi-graf-pastilla" style={estiloChip(colocaChip(yBot, ancho ? textoMin.length * 7.5 + 12 : 60))} aria-hidden="true">{textoMin}</span>
            )}
          </>
        )}
        {leyendo && (
          <span className="fi-graf-lectura">
            <span className="fi-graf-lectura-fecha">{etiquetaPunto(puntos[i]!)}</span>
            <span className="fi-graf-lectura-txt">
              {t.rich("app_ficha_graf_lectura", {
                estrategia: porcentaje(ei, 1, locale),
                sp: porcentaje(si, 1, locale),
                diferencia: signo(dif, 1, locale),
                b: (c) => <b>{c}</b>,
                dif: (c) => {
                  const tono = claseRetorno(dif, 1);
                  return (
                    <span style={{ color: tono === "bien" ? "var(--good)" : tono === "mal" ? "var(--bad)" : "var(--ink2)", fontWeight: 600 }}>{c}</span>
                  );
                },
              })}
            </span>
          </span>
        )}
      </div>
      <div className="fi-graf-fechas" aria-hidden="true">
        <span>{fechasHoras ? puntos[0]!.hora : dia(puntos[0]!.dia)}</span>
        <span>{fechasHoras ? puntos[m - 1]!.hora : dia(puntos[m - 1]!.dia)}</span>
      </div>

      {opciones.length > 0 && selector}
    </div>
  );
}
