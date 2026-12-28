"use client";

import { useState, useId, type PointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import { fechaLarga, parsearPct, porcentajeSeguimiento } from "./seguimientoModelo";
import type { SerieCartera } from "./seguimientoApi";

type PuntoTres = { c: number; s: number | null; e: number | null; fecha: string | null; hora: string | null };
export type PuntoActivoCurva = { c: number; fecha: string | null; hora: string | null } | null;

const CURVA_ANCHO = 320;
const CURVA_ALTO = 176;
const CURVA_PAD_SUP = 12;
const CURVA_PAD_INF = 12;

function puntosDeSerie(serie: SerieCartera): PuntoTres[] {
  const n = Math.min(serie.c.length, serie.s.length);
  const horas = Array.isArray(serie.t) ? serie.t : [];
  const puntos: PuntoTres[] = [];
  for (let i = 0; i < n; i += 1) {
    // "" es dato desconocido: la referencia se corta, nunca vale cero.
    const c = parsearPct(serie.c[i]);
    if (c === null) continue;
    const fechaBruta = serie.d?.[i];
    const horaBruta = horas.length > i ? horas[i] : null;
    puntos.push({
      c,
      s: parsearPct(serie.s[i]),
      e: parsearPct(serie.e[i]),
      fecha: fechaBruta ?? null,
      hora: horaBruta && horaBruta.trim() ? horaBruta : null,
    });
  }
  return puntos;
}

function trazo(puntos: readonly (readonly [number, number])[]): string {
  if (puntos.length < 2) return "";
  return puntos.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
}

/** Curva de Seguimiento con guía, punto y lectura al tocar, arrastrar o pasar el ratón. */
export function CurvaSeguimiento({
  serie,
  etiquetaEstrategia,
  conEstrategia,
  className,
  esDia = false,
  atenuada = false,
  onPuntoActivo,
}: {
  serie: SerieCartera;
  etiquetaEstrategia: string | null;
  conEstrategia?: boolean;
  className?: string;
  esDia?: boolean;
  atenuada?: boolean;
  onPuntoActivo?: (punto: PuntoActivoCurva) => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [cursor, setCursor] = useState<{ i: number; fraccion: number } | null>(null);
  const puntos = puntosDeSerie(serie);

  if (puntos.length < 2) {
    const textoVacio = serie.inicio
      ? t("seguimiento_curva_desde", { fecha: fechaLarga(serie.inicio, locale) })
      : t("seguimiento_sin_datos_curva");
    return (
      <div className={`mi-curva vacia${className ? ` ${className}` : ""}${atenuada ? " atenuada" : ""}`}>
        <p className="mi-curva-vacia">{textoVacio}</p>
      </div>
    );
  }

  const conHoras = esDia && puntos.every((p) => Boolean(p.hora));
  const hayEstrategia = Boolean(etiquetaEstrategia) && puntos.some((p) => p.e !== null);
  const spComoIndice = conEstrategia ?? Boolean(etiquetaEstrategia);
  const valores = (p: PuntoTres) => [p.c, p.s, hayEstrategia ? p.e : null].filter((v) => v !== null);
  const todos = puntos.flatMap(valores);
  let lo = Math.min(...todos);
  let hi = Math.max(...todos);
  if (hi - lo < 0.05) { hi += 1; lo -= 1; }
  const Y = (v: number) => CURVA_PAD_SUP + ((hi - v) / (hi - lo)) * (CURVA_ALTO - CURVA_PAD_SUP - CURVA_PAD_INF);
  const X = (i: number) => (i / (puntos.length - 1)) * CURVA_ANCHO;
  const ptsC = puntos.map((p, i) => [X(i), Y(p.c)] as const);
  const ptsS = puntos.flatMap((p, i) => (p.s !== null ? [[X(i), Y(p.s)] as const] : []));
  const ptsE = hayEstrategia
    ? puntos.flatMap((p, i) => (p.e !== null ? [[X(i), Y(p.e)] as const] : []))
    : null;
  const caminoC = trazo(ptsC);
  const caminoS = trazo(ptsS);
  const caminoE = ptsE ? trazo(ptsE) : null;
  const caminoArea = `${caminoC}L${CURVA_ANCHO} ${CURVA_ALTO}L0 ${CURVA_ALTO}Z`;
  const gradId = `mi-scg-${uid}`;
  const primero = puntos[0]!;
  const final = puntos[puntos.length - 1]!;
  const corta = new Intl.DateTimeFormat(localeTag(locale), { day: "numeric", month: "short", timeZone: "UTC" });
  const diaCorto = (iso: string) => corta.format(new Date(`${iso}T00:00:00Z`)).replace(/\.$/, "");

  const activo = cursor && puntos[cursor.i]
    ? { i: cursor.i, fraccion: cursor.fraccion, punto: puntos[cursor.i]! }
    : null;

  const fijarCursor = (siguiente: { i: number; fraccion: number } | null) => {
    setCursor(siguiente);
    if (!onPuntoActivo) return;
    if (!siguiente || !puntos[siguiente.i]) {
      onPuntoActivo(null);
      return;
    }
    const p = puntos[siguiente.i]!;
    onPuntoActivo({ c: p.c, fecha: p.fecha, hora: p.hora });
  };

  const mover = (evento: PointerEvent<HTMLDivElement>) => {
    const rect = evento.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraccion = Math.max(0, Math.min(1, (evento.clientX - rect.left) / rect.width));
    const i = Math.round(fraccion * (puntos.length - 1));
    fijarCursor({ i, fraccion });
  };

  const alTecla = (evento: React.KeyboardEvent<HTMLDivElement>) => {
    const ultimo = puntos.length - 1;
    const base = cursor?.i ?? ultimo;
    if (evento.key === "Escape") {
      evento.preventDefault();
      fijarCursor(null);
      return;
    }
    const paso = Math.max(1, Math.round(ultimo * 0.1));
    let i: number | null = null;
    if (evento.key === "ArrowLeft" || evento.key === "ArrowDown") i = Math.max(0, base - 1);
    else if (evento.key === "ArrowRight" || evento.key === "ArrowUp") i = Math.min(ultimo, base + 1);
    else if (evento.key === "PageDown") i = Math.max(0, base - paso);
    else if (evento.key === "PageUp") i = Math.min(ultimo, base + paso);
    else if (evento.key === "Home") i = 0;
    else if (evento.key === "End") i = ultimo;
    else return;
    evento.preventDefault();
    fijarCursor({ i, fraccion: ultimo > 0 ? i / ultimo : 0 });
  };

  const alFoco = () => {
    if (!cursor) {
      const i = puntos.length - 1;
      fijarCursor({ i, fraccion: 1 });
    }
  };

  const etiquetaDePunto = (p: PuntoTres) =>
    conHoras && p.hora ? p.hora : (p.fecha ? fechaLarga(p.fecha, locale) : "");
  const puntoTexto = activo?.punto ?? puntos[puntos.length - 1]!;
  const etiquetaTexto = etiquetaDePunto(puntoTexto);
  const textoValor = etiquetaTexto
    ? `${etiquetaTexto} · ${t("seguimiento_tu_cartera")} ${porcentajeSeguimiento(puntoTexto.c, 1, locale)}${puntoTexto.s !== null ? ` · ${t("seguimiento_sp500")} ${porcentajeSeguimiento(puntoTexto.s, 1, locale)}` : ""}${hayEstrategia && etiquetaEstrategia && puntoTexto.e !== null ? ` · ${etiquetaEstrategia} ${porcentajeSeguimiento(puntoTexto.e, 1, locale)}` : ""}`
    : undefined;

  return (
    <div className={`mi-curva${className ? ` ${className}` : ""}${atenuada ? " atenuada" : ""}`}>
      <div className="mi-curva-zona">
      <div
        className={`mi-curva-svg${activo ? " viendo" : ""}`}
        tabIndex={0}
        role="slider"
        aria-label={t("seguimiento_curva_aria")}
        aria-valuemin={0}
        aria-valuemax={puntos.length - 1}
        aria-valuenow={activo?.i ?? puntos.length - 1}
        aria-valuetext={textoValor}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse") e.currentTarget.setPointerCapture?.(e.pointerId);
          mover(e);
        }}
        onPointerMove={mover}
        onPointerUp={() => fijarCursor(null)}
        onPointerLeave={() => fijarCursor(null)}
        onPointerCancel={() => fijarCursor(null)}
        onKeyDown={alTecla}
        onFocus={alFoco}
        onBlur={() => fijarCursor(null)}
      >
        <svg viewBox={`0 0 ${CURVA_ANCHO} ${CURVA_ALTO}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="0" y1={CURVA_PAD_SUP} x2="0" y2={CURVA_ALTO}>
              <stop offset="0" style={{ stopColor: "var(--mi-linea)" }} stopOpacity="0.18" />
              <stop offset="1" style={{ stopColor: "var(--mi-linea)" }} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((k) => {
            const y = CURVA_PAD_SUP + (k / 3) * (CURVA_ALTO - CURVA_PAD_SUP - CURVA_PAD_INF);
            return <line key={k} className="sg-rejilla" x1="0" x2={CURVA_ANCHO} y1={y} y2={y} vectorEffect="non-scaling-stroke" />;
          })}
          {lo <= 0 && hi >= 0 && (
            <line className="sg-cero" x1="0" x2={CURVA_ANCHO} y1={Y(0)} y2={Y(0)} vectorEffect="non-scaling-stroke" />
          )}
          <path d={caminoArea} fill={`url(#${gradId})`} />
          <path d={caminoS} className={spComoIndice ? "sg-linea indice" : "sg-linea ref"} vectorEffect="non-scaling-stroke" />
          {caminoE && <path d={caminoE} className="sg-linea ref" vectorEffect="non-scaling-stroke" />}
          <path d={caminoC} className="sg-linea propia" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="sg-guia" style={activo ? { left: `${activo.fraccion * 100}%` } : undefined} aria-hidden="true" />
        <span
          className="sg-punto"
          style={activo ? { left: `${activo.fraccion * 100}%`, top: `${(Y(activo.punto.c) * 100) / CURVA_ALTO}%` } : undefined}
          aria-hidden="true"
        />
      </div>
        <div className="sg-lectura" role="status">
          {activo && (
            <>
              {etiquetaDePunto(activo.punto) && (
                <p className="sg-lectura-fecha">{etiquetaDePunto(activo.punto)}</p>
              )}
              <div>
                <span className="sw" />
                <span>{t("seguimiento_tu_cartera")}</span>
                <b className="num">{porcentajeSeguimiento(activo.punto.c, 1, locale)}</b>
              </div>
              {hayEstrategia && etiquetaEstrategia && activo.punto.e !== null && (
                <div>
                  <span className="sw est" />
                  <span>{etiquetaEstrategia}</span>
                  <b className="num">{porcentajeSeguimiento(activo.punto.e, 1, locale)}</b>
                </div>
              )}
              {activo.punto.s !== null && (
                <div>
                  <span className="sw sp" />
                  <span>{t("seguimiento_sp500")}</span>
                  <b className="num">{porcentajeSeguimiento(activo.punto.s, 1, locale)}</b>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {conHoras && primero.hora && final.hora ? (
        <div className="sg-fechas num" aria-hidden="true">
          <span>{primero.hora}</span>
          <span>{final.hora}</span>
        </div>
      ) : (primero.fecha && final.fecha ? (
        <div className="sg-fechas" aria-hidden="true">
          <span>{diaCorto(primero.fecha)}</span>
          <span>{diaCorto(final.fecha)}</span>
        </div>
      ) : null)}
    </div>
  );
}
