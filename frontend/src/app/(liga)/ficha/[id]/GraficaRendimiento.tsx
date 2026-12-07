"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { localeTag, type Locale } from "@/i18n/locale";
import type { RendimientoFicha } from "@/lib/liga/api";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { PERIODOS, indiceCercano, periodosDisponibles, ventana, type Periodo } from "@/lib/liga/grafica";
import { claseDe } from "../../liga/ListaRanking";

const ALTO = 196;
const PAD_Y = 10;

const ETIQUETAS: Record<Periodo, string> = {
  dia: "strategies_period_day",
  semana: "strategies_period_week",
  mes: "strategies_period_month",
  jornada: "strategies_period_round",
  total: "strategies_period_total",
};

const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);

/** Gráfica limpia Estrategia vs S&P 500 como en la app: trazo sin rejilla, cursor táctil y pastillas de periodo. */
export function GraficaRendimiento({ serie, locale }: {
  serie: RendimientoFicha["serie"];
  metricas?: RendimientoFicha["metricas"];
  locale: Locale;
}) {
  const t = useTranslations();
  const contenedor = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(320);
  const [periodo, setPeriodo] = useState<Periodo>("total");
  const [cursor, setCursor] = useState<number | null>(null);

  const disponibles = periodosDisponibles(serie);
  const activo: Periodo = disponibles[periodo] ? periodo : "total";
  const puntos = ventana(serie, activo);
  const m = puntos.length;

  const hayCurva = m >= 2;
  useEffect(() => {
    const elemento = contenedor.current;
    if (!elemento) return;
    const observador = new ResizeObserver(([entrada]) => setAncho(Math.max(200, entrada.contentRect.width)));
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [hayCurva]);

  const corta = new Intl.DateTimeFormat(localeTag(locale), { day: "numeric", month: "short", timeZone: "UTC" });
  const dia = (iso: string) => corta.format(aFecha(iso)).replace(/\.$/, "");

  if (m < 2) return <p className="fi-pie">{t("strategies_chart_insufficient_data")}</p>;

  const opciones = PERIODOS.filter((p) => disponibles[p]);
  const ee = puntos.map((p) => p.estrategia);
  const ss = puntos.map((p) => p.sp500);
  const lo = Math.min(...ee, ...ss, 0);
  const hi = Math.max(...ee, ...ss, 0);
  const x = (k: number) => (k / (m - 1)) * ancho;
  const y = (v: number) => PAD_Y + (1 - (v - lo) / (hi - lo || 1)) * (ALTO - PAD_Y * 2);
  const linea = (vs: number[]) => vs.map((v, k) => `${k && !puntos[k]?.salto ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const i = cursor !== null && cursor < m ? cursor : m - 1;
  const ei = ee[i] ?? 0;
  const si = ss[i] ?? 0;
  const d = ei - si;
  const clase = claseDe(d);

  const mover = (e: PointerEvent<SVGSVGElement>) => {
    const caja = e.currentTarget.getBoundingClientRect();
    setCursor(indiceCercano(e.clientX - caja.left, 0, caja.width || ancho, m));
  };

  return (
    <div className="fi-graf-bloque">
      <div className="fi-graf-cab">
        {cursor !== null && <small>{dia(puntos[i]!.dia)}</small>}
        <p className="num">
          {t.rich("app_ficha_graf_lectura", {
            estrategia: porcentaje(ei, 1, locale),
            sp: porcentaje(si, 1, locale),
            diferencia: signo(d, 1, locale),
            b: (c) => <b>{c}</b>,
            dif: (c) => <span className={`${clase || "igual"}-t`}>{c}</span>,
          })}
        </p>
      </div>

      <div ref={contenedor} className="fi-graf">
        <svg
          viewBox={`0 0 ${ancho} ${ALTO}`}
          role="img"
          aria-label={t("strategies_chart_aria")}
          onPointerDown={mover}
          onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) mover(e); }}
          onPointerUp={() => setCursor(null)}
          onPointerCancel={() => setCursor(null)}
          onPointerLeave={() => setCursor(null)}
        >
          <line x1={0} x2={ancho} y1={y(0)} y2={y(0)} stroke="var(--line2)" strokeWidth={1} />
          <path d={linea(ss)} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 4" />
          <path d={linea(ee)} fill="none" stroke="var(--ink)" strokeWidth={2.2} strokeLinejoin="round" />
          {cursor !== null && <line x1={x(i)} x2={x(i)} y1={0} y2={ALTO} stroke="var(--ink2)" strokeWidth={1} opacity={0.6} />}
          <circle cx={x(i)} cy={y(ei)} r={5} fill="var(--ink)" stroke="var(--bg)" strokeWidth={3} />
        </svg>
      </div>

      {opciones.length > 1 && (
        <div className="fi-periodos" role="tablist" aria-label={t("strategies_period_group")}>
          {opciones.map((p) => {
            const seleccionado = p === activo;
            return (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={seleccionado}
                className={`fi-periodo-btn${seleccionado ? " activo" : ""}`}
                onClick={() => { setPeriodo(p); setCursor(null); }}
              >
                {t(ETIQUETAS[p])}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
