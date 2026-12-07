"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signo } from "@vennett/liga-dominio";
import { normalizeLocale } from "@/i18n/locale";
import { calcularCurva, type PuntoRebasado } from "./modelo";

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
