"use client";

// Qué sumó o restó cada empresa en la última jornada: aporte = peso × lo que rindió la empresa.

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale, type Locale } from "@/i18n/locale";
import type { AportesFicha as Aportes } from "@/lib/liga/api";
import { porcentaje } from "@vennett/liga-dominio";

const MENOS = "−";
const VISIBLES_SUBEN = 3;
const VISIBLES_BAJAN = 2;

const puntos = (v: number, locale: Locale) => {
  const cifra = new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v));
  return `${v < 0 ? MENOS : "+"}${cifra}`;
};

/** Con más de cinco empresas, las tres que más suman y las dos que más restan; el resto, desplegable. */
export function filasVisibles<T>(filas: readonly T[], todas: boolean): T[] {
  if (todas || filas.length <= VISIBLES_SUBEN + VISIBLES_BAJAN) return [...filas];
  return [...filas.slice(0, VISIBLES_SUBEN), ...filas.slice(-VISIBLES_BAJAN)];
}

export function AportesFicha({ aportes, nombres }: { aportes: Aportes | null | undefined; nombres: Record<string, string> }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [todas, setTodas] = useState(false);
  if (!aportes || aportes.filas.length === 0) return null;

  const { filas } = aportes;
  const mayor = Math.max(...filas.map((f) => Math.abs(f.aporte)), 0.0001);
  const plegable = filas.length > VISIBLES_SUBEN + VISIBLES_BAJAN;
  const pct = (v: number) => porcentaje(v, 1, locale);

  return (
    <section className="fi-sec fi-aportes" aria-labelledby="fi-aportes-h">
      <h2 className="fi-h2" id="fi-aportes-h">{t(aportes.oficial ? "app_ficha_aportes_h" : "app_ficha_aportes_h_curso")}</h2>
      <p className="fi-mini">{t("app_ficha_aportes_sub", { round: aportes.numero })}</p>
      <ul className="fi-lista-plana">
        {filasVisibles(filas, todas).map((f, idx) => (
          <li className={`fi-emp-fila${idx > 0 ? " sep" : ""}`} key={f.ticker}>
            <div className="fi-emp-izq">
              <b>{nombres[f.ticker] ?? f.ticker}</b>
              <small>{t("app_ficha_aportes_fila", { peso: porcentaje(f.peso, 1, locale).replace(/^\+/, ""), rent: pct(f.rentabilidad) })}</small>
            </div>
            <div className="fi-aporte">
              <b className={`num ${f.aporte < 0 ? "dn" : "up"}`}>{puntos(f.aporte, locale)}</b>
              <span className="fi-aporte-barra" aria-hidden="true">
                <i className={f.aporte < 0 ? "dn" : "up"} style={{ width: `${(Math.abs(f.aporte) / mayor) * 50}%` }} />
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="fi-aportes-suma"><span>{t("app_ficha_aportes_suma", { count: filas.length })}</span><b className="num">{pct(aportes.rentabilidad)}</b></div>
      {plegable && (
        <button type="button" className="fi-aportes-ver" aria-expanded={todas} onClick={() => setTodas((v) => !v)}>
          {t(todas ? "app_ficha_aportes_menos" : "app_ficha_aportes_ver", { count: filas.length })}
        </button>
      )}
      <p className="fi-pie">{t("app_ficha_aportes_pie")}{aportes.oficial ? "" : ` ${t("app_ficha_aportes_provisional")}`}</p>
    </section>
  );
}
