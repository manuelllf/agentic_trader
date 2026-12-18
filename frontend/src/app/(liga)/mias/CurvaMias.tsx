"use client";

import { useId, useState, type PointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { normalizeLocale } from "@/i18n/locale";
import { calcularCurva, type PuntoRebasado } from "./modelo";
import type { SerieCartera } from "./seguimientoApi";

const ANCHO = 320;
const ALTO = 180;

/** Curva suave sin ejes: estrategia en tinta, S&P discontinuo, degradado con el color del escudo. */
export function CurvaMias({
  puntos,
  colorEscudo,
  className,
}: {
  puntos: readonly PuntoRebasado[];
  colorEscudo: string;
  className?: string;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const datos = calcularCurva(puntos, ANCHO, ALTO);

  if (!datos) {
    return (
      <div className={`mi-curva vacia${className ? ` ${className}` : ""}`}>
        <p className="mi-curva-vacia">{t("mias_sin_datos_curva")}</p>
      </div>
    );
  }

  const gradId = `mi-cg-${uid}`;
  const maskGradId = `mi-cmg-${uid}`;
  const maskId = `mi-cm-${uid}`;
  const pct = locale === "en" ? "%" : "\u00A0%";

  return (
    <div className={`mi-curva${className ? ` ${className}` : ""}`}>
      <div className="mi-curva-svg">
        <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={colorEscudo} stopOpacity="0.42" />
              <stop offset="1" stopColor={colorEscudo} stopOpacity="0" />
            </linearGradient>
            <linearGradient id={maskGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="0.72" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <mask id={maskId}>
              <rect x="0" y="0" width={ANCHO} height={ALTO} fill={`url(#${maskGradId})`} />
            </mask>
          </defs>
          <path d={datos.caminoArea} fill={`url(#${gradId})`} mask={`url(#${maskId})`} />
          <path
            d={datos.caminoSp}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="1.6"
            strokeDasharray="2 5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={datos.caminoPropia}
            fill="none"
            stroke="var(--ink)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span className="mi-curva-punto" style={{ top: `${datos.yPropiaPct}%` }} aria-hidden="true" />
      </div>
      <div className="mi-curva-etiqs" aria-hidden="true">
        <span className="mi-curva-etiq propia num" style={{ top: `${datos.etiqPropiaPct}%` }}>
          {`${signo(datos.finalPropia, 1, locale)}${pct}`}
        </span>
        <span className="mi-curva-etiq num" style={{ top: `${datos.etiqSpPct}%` }}>
          {`S&P ${signo(datos.finalSp, 1, locale)}${pct}`}
        </span>
      </div>
    </div>
  );
}

type PuntoTres = { c: number; s: number; e: number | null };

const CURVA_ANCHO = 320;
const CURVA_ALTO = 180;
const CURVA_SEP_PCT = 17;

function puntosDeSerie(serie: SerieCartera): PuntoTres[] {
  const n = Math.min(serie.c.length, serie.s.length);
  const puntos: PuntoTres[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = Number(serie.c[i]);
    const s = Number(serie.s[i]);
    if (!Number.isFinite(c) || !Number.isFinite(s)) continue;
    const eBruto = serie.e.length > i ? Number(serie.e[i]) : NaN;
    puntos.push({ c, s, e: Number.isFinite(eBruto) ? eBruto : null });
  }
  return puntos;
}

function trazoSuave(puntos: readonly (readonly [number, number])[]): string {
  if (puntos.length < 2) return "";
  let d = `M${puntos[0]![0].toFixed(1)} ${puntos[0]![1].toFixed(1)}`;
  for (let i = 0; i < puntos.length - 1; i += 1) {
    const p0 = puntos[i - 1] ?? puntos[i]!;
    const p1 = puntos[i]!;
    const p2 = puntos[i + 1]!;
    const p3 = puntos[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** Curva de Seguimiento con guía, punto y lectura al tocar, arrastrar o pasar el ratón. */
export function CurvaSeguimiento({
  serie,
  etiquetaEstrategia,
  colorEscudo = "var(--accent)",
  className,
}: {
  serie: SerieCartera;
  etiquetaEstrategia: string | null;
  colorEscudo?: string;
  className?: string;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [cursor, setCursor] = useState<{ i: number; fraccion: number } | null>(null);
  const puntos = puntosDeSerie(serie);

  if (puntos.length < 2) {
    return (
      <div className={`mi-curva vacia${className ? ` ${className}` : ""}`}>
        <p className="mi-curva-vacia">{t("seguimiento_sin_datos_curva")}</p>
      </div>
    );
  }

  const hayEstrategia = Boolean(etiquetaEstrategia) && puntos.some((p) => p.e !== null);
  const todos = puntos.flatMap((p) => (p.e !== null ? [p.c, p.s, p.e] : [p.c, p.s]));
  todos.push(0);
  const minOriginal = Math.min(...todos);
  const maxOriginal = Math.max(...todos);
  const pad = (maxOriginal - minOriginal) * 0.16 || 1;
  const lo = minOriginal - pad;
  const hi = maxOriginal + pad;
  const Y = (v: number) => (CURVA_ALTO - ((v - lo) / (hi - lo)) * CURVA_ALTO);
  const X = (i: number) => (i / (puntos.length - 1)) * CURVA_ANCHO;
  const ptsC = puntos.map((p, i) => [X(i), Y(p.c)] as const);
  const ptsS = puntos.map((p, i) => [X(i), Y(p.s)] as const);
  const ptsE = hayEstrategia ? puntos.map((p, i) => [X(i), Y(p.e ?? 0)] as const) : null;
  const caminoC = trazoSuave(ptsC);
  const caminoS = trazoSuave(ptsS);
  const caminoE = ptsE ? trazoSuave(ptsE) : null;
  const caminoArea = `${caminoC}L${CURVA_ANCHO} ${CURVA_ALTO}L0 ${CURVA_ALTO}Z`;
  const gradId = `mi-scg-${uid}`;
  const maskGradId = `mi-scmg-${uid}`;
  const maskId = `mi-scm-${uid}`;
  const final = puntos[puntos.length - 1]!;

  const yFinalC = (Y(final.c) * 100) / CURVA_ALTO;
  let etiquetas: { clave: "c" | "s" | "e"; y: number; texto: string; propia: boolean }[] = [
    { clave: "c", y: yFinalC, texto: porcentaje(final.c, 1, locale), propia: true },
    { clave: "s", y: (Y(final.s) * 100) / CURVA_ALTO, texto: `${t("seguimiento_sp500")} ${porcentaje(final.s, 1, locale)}`, propia: false },
  ];
  if (hayEstrategia && final.e !== null) {
    etiquetas.push({
      clave: "e",
      y: (Y(final.e) * 100) / CURVA_ALTO,
      texto: t("seguimiento_etiqueta_estrategia", { valor: porcentaje(final.e, 1, locale) }),
      propia: false,
    });
  }
  etiquetas = etiquetas.sort((a, b) => a.y - b.y);
  for (let i = 1; i < etiquetas.length; i += 1) {
    if (etiquetas[i]!.y - etiquetas[i - 1]!.y < CURVA_SEP_PCT) {
      etiquetas[i]!.y = Math.min(94, etiquetas[i - 1]!.y + CURVA_SEP_PCT);
    }
  }

  const activo = cursor && puntos[cursor.i]
    ? { i: cursor.i, fraccion: cursor.fraccion, punto: puntos[cursor.i]! }
    : null;

  const mover = (evento: PointerEvent<HTMLDivElement>) => {
    const rect = evento.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraccion = Math.max(0, Math.min(1, (evento.clientX - rect.left) / rect.width));
    const i = Math.round(fraccion * (puntos.length - 1));
    setCursor({ i, fraccion });
  };

  return (
    <div className={`mi-curva${className ? ` ${className}` : ""}`}>
      <div
        className={`mi-curva-svg${activo ? " viendo" : ""}`}
        onPointerDown={mover}
        onPointerMove={mover}
        onPointerLeave={() => setCursor(null)}
        onPointerCancel={() => setCursor(null)}
      >
        <svg viewBox={`0 0 ${CURVA_ANCHO} ${CURVA_ALTO}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={colorEscudo} stopOpacity="0.42" />
              <stop offset="1" stopColor={colorEscudo} stopOpacity="0" />
            </linearGradient>
            <linearGradient id={maskGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="0.72" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <mask id={maskId}>
              <rect x="0" y="0" width={CURVA_ANCHO} height={CURVA_ALTO} fill={`url(#${maskGradId})`} />
            </mask>
          </defs>
          <path d={caminoArea} fill={`url(#${gradId})`} mask={`url(#${maskId})`} />
          <path
            d={caminoS}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="1.6"
            strokeDasharray="2 5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {caminoE && (
            <path
              d={caminoE}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.8"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={caminoC}
            fill="none"
            stroke="var(--ink)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span className="mi-curva-punto" style={{ top: `${yFinalC}%` }} aria-hidden="true" />
        <span className="sg-guia" style={activo ? { left: `${activo.fraccion * 100}%` } : undefined} aria-hidden="true" />
        <span
          className="sg-punto"
          style={activo ? { left: `${activo.fraccion * 100}%`, top: `${(Y(activo.punto.c) * 100) / CURVA_ALTO}%` } : undefined}
          aria-hidden="true"
        />
        <div className="sg-lectura" role="status">
          {activo && (
            <>
              <div>
                <span className="sw" />
                <span>{t("seguimiento_tu_cartera")}</span>
                <b className="num">{porcentaje(activo.punto.c, 1, locale)}</b>
              </div>
              {hayEstrategia && etiquetaEstrategia && activo.punto.e !== null && (
                <div>
                  <span className="sw est" />
                  <span>{etiquetaEstrategia}</span>
                  <b className="num">{porcentaje(activo.punto.e, 1, locale)}</b>
                </div>
              )}
              <div>
                <span className="sw sp" />
                <span>{t("seguimiento_sp500")}</span>
                <b className="num">{porcentaje(activo.punto.s, 1, locale)}</b>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="mi-curva-etiqs" aria-hidden="true">
        {etiquetas.map((etq) => (
          <span
            key={etq.clave}
            className={`mi-curva-etiq${etq.propia ? " propia" : ""} num`}
            style={{ top: `${etq.y}%` }}
          >
            {etq.texto}
          </span>
        ))}
      </div>
    </div>
  );
}
